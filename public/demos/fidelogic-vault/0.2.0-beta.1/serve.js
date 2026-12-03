/**
 * Worker の中で、1 件のセッションの要求を処理する。
 *
 * セッションのハンドルは、ここで保持する。要求は届いた順に処理し、
 * 初期化を除く操作は、受け取ったその場で終える。
 *
 * 受け取った秘密の領域は、処理の結果によらず消去する。応答に含める値は転送し、
 * 送れなかった値は消去する。
 * モジュールが使えなくなった場合と、想定外の例外があった場合は、線形メモリの全体をゼロで上書きしてから
 * `fatal` を 1 回だけ通知し、以後の要求を実行しない。通知には、例外のメッセージや値を含めない。
 *
 * 上書きは、この Worker が故障を検知した場合に限る。応答しない Worker は、呼び出し元が上限の時間の経過で
 * 停止するため、線形メモリは上書きされず、ブラウザが解放するまで残る。
 */
import { LinearMemory, LinearMemoryError, } from "./memory.js";
import { createHostRandom } from "./random.js";
/** この SDK が想定する、C ABI の版。`fidelogic_wasm_abi_version` の戻り値と一致しなければ使わない。 */
export const EXPECTED_ABI_VERSION = 1;
const SUCCESS = 0;
const INVALID_STATE = 5;
/** どのセッションも指さないハンドル。モジュールは `InvalidState` で拒否する。 */
const NO_HANDLE = 0;
/** エントリの識別子の長さ。 */
const ENTRY_ID_LEN = 16;
/** Slot 1 の salt の長さ。 */
const PRF_SALT_LEN = 32;
/** 資格情報を受け取る要求と、呼び出すエクスポート。 */
const CREDENTIAL_EXPORTS = {
    unlockPassword: "fidelogic_wasm_vault_unlock_password",
    unlockRecoveryCode: "fidelogic_wasm_vault_unlock_recovery_code",
    unlockPrf: "fidelogic_wasm_vault_unlock_prf",
    reauthPassword: "fidelogic_wasm_vault_reauth_password",
    reauthRecoveryCode: "fidelogic_wasm_vault_reauth_recovery_code",
    changePassword: "fidelogic_wasm_vault_change_password",
};
/**
 * 実行の後に、セッションが解錠状態かを確かめる要求。
 *
 * 失敗した場合 (経過の通知は成功でも) に、無操作の期限か再認証の連続失敗で施錠した可能性があるものである。
 */
const LOCK_CHECKED_OPS = new Set([
    "elapse",
    "reauthPassword",
    "reauthRecoveryCode",
    "changePassword",
    "addPrfSlot",
    "removePrfSlot",
    "listEntries",
    "getSecretField",
    "upsertEntry",
    "deleteEntry",
    "seal",
]);
/**
 * 値を読み出す呼び出しを、1 つのスコープで実行する。
 *
 * 読み出しの後の解放などで失敗した場合は、`keep` に渡された値を消去し、呼び出し元へ渡さない。
 */
function readOutputs(memory, body) {
    const copies = [];
    const keep = (copy) => {
        copies.push(copy);
        return copy;
    };
    try {
        return memory.scope((scope) => body(scope, keep));
    }
    catch (error) {
        for (const copy of copies) {
            copy.fill(0);
        }
        throw error;
    }
}
/** 要求に含まれる秘密の領域を消去する。実行しない要求にも適用する。 */
function wipeSecret(data) {
    const secret = data?.secret;
    if (secret instanceof ArrayBuffer) {
        new Uint8Array(secret).fill(0);
    }
}
/** 1 つの Worker が担う、1 件のセッション。 */
class Session {
    #endpoint;
    #instantiate;
    #memory;
    /** 故障したときに上書きする、インスタンスの線形メモリ。 */
    #linearMemory;
    #handle;
    #initializing = false;
    #failed = false;
    constructor(endpoint, instantiate) {
        this.#endpoint = endpoint;
        this.#instantiate = instantiate;
    }
    receive(data) {
        try {
            if (this.#failed) {
                return;
            }
            const request = data;
            if (request.op === "init") {
                void this.#initialize(request.id, request.module);
                return;
            }
            if (this.#memory === undefined) {
                this.fail();
                return;
            }
            this.#respond(this.#memory, request);
        }
        catch {
            this.fail();
        }
        finally {
            wipeSecret(data);
        }
    }
    /**
     * 線形メモリを上書きしてから `fatal` を通知し、以後の要求を実行しない状態にする。
     *
     * 故障したインスタンスは二度と呼ばないため、全体を上書きしてよい。上書きに失敗しても通知は行う。
     */
    fail() {
        if (this.#failed) {
            return;
        }
        this.#failed = true;
        this.#wipeLinearMemory();
        try {
            this.#post({ type: "fatal" });
        }
        catch {
            // 通知の手段が無い場合は、呼び出し元の上限の経過に任せる。
        }
    }
    /** 線形メモリの全体をゼロで上書きする。失敗は無視する (呼び出し元は、続けて `fatal` を通知する)。 */
    #wipeLinearMemory() {
        try {
            if (this.#linearMemory !== undefined) {
                new Uint8Array(this.#linearMemory.buffer).fill(0);
            }
        }
        catch {
            // 上書きできない場合も、故障の通知を優先する。
        }
    }
    async #initialize(id, module) {
        if (this.#initializing || this.#memory !== undefined) {
            this.fail();
            return;
        }
        this.#initializing = true;
        try {
            const instance = await this.#instantiate(module, {
                env: { fidelogic_host_random: createHostRandom(() => this.#linearMemory) },
            });
            if (this.#failed) {
                return;
            }
            const exports = instance.exports;
            if (!(exports.memory instanceof WebAssembly.Memory)) {
                this.fail();
                return;
            }
            this.#linearMemory = exports.memory;
            if (exports.fidelogic_wasm_abi_version() !== EXPECTED_ABI_VERSION) {
                this.fail();
                return;
            }
            this.#memory = new LinearMemory(exports);
            this.#initializing = false;
            this.#post({ type: "reply", id, status: SUCCESS });
        }
        catch {
            this.fail();
        }
    }
    #respond(memory, request) {
        let result;
        try {
            result = this.#execute(memory, request);
        }
        catch (error) {
            const recoverable = error instanceof LinearMemoryError &&
                error.code === "allocationFailed" &&
                !memory.discarded;
            if (!recoverable) {
                throw error;
            }
            this.#post({ type: "allocationFailed", id: request.id });
            return;
        }
        this.#reply(request.id, result, this.#isLocked(memory, request.op, result.status));
    }
    /**
     * 要求の実行の後に、セッションが解錠状態でなくなったかを返す。
     *
     * 確かめるのは {@link LOCK_CHECKED_OPS} の要求のうち、失敗したものと経過の通知だけである。
     * 成功したセッションの操作は、解錠状態でなければ成功しない。
     */
    #isLocked(memory, op, status) {
        const handle = this.#handle;
        if (handle === undefined ||
            !LOCK_CHECKED_OPS.has(op) ||
            (status === SUCCESS && op !== "elapse")) {
            return false;
        }
        return memory.call((e) => e.fidelogic_wasm_vault_is_unlocked, handle) === 0;
    }
    /** 要求の結果を通知する。値は転送し、送れなかった値は消去する。 */
    #reply(id, { status, output, recoveryCode }, locked) {
        const values = [output, recoveryCode].filter((value) => value !== undefined);
        try {
            this.#post({
                type: "reply",
                id,
                status,
                ...(output === undefined ? {} : { output: output.buffer }),
                ...(recoveryCode === undefined ? {} : { recoveryCode: recoveryCode.buffer }),
                ...(locked ? { locked: true } : {}),
            }, values.map((value) => value.buffer));
        }
        catch (error) {
            for (const value of values) {
                value.fill(0);
            }
            throw error;
        }
    }
    #execute(memory, request) {
        switch (request.op) {
            case "createVault":
                return this.#createVault(memory, new Uint8Array(request.secret));
            case "open":
                return { status: this.#open(memory, new Uint8Array(request.vault), request.timing) };
            case "unlockPassword":
            case "unlockRecoveryCode":
            case "unlockPrf":
            case "reauthPassword":
            case "reauthRecoveryCode":
            case "changePassword": {
                const credential = CREDENTIAL_EXPORTS[request.op];
                const status = memory.scope((scope) => {
                    const secret = scope.input(new Uint8Array(request.secret));
                    return memory.call((e) => e[credential], this.#handle ?? NO_HANDLE, secret.ptr, secret.len);
                });
                return { status };
            }
            case "prfSalt":
                return this.#prfSalt(memory);
            case "addPrfSlot":
                return {
                    status: this.#addPrfSlot(memory, new Uint8Array(request.secret), new Uint8Array(request.salt)),
                };
            case "removePrfSlot":
                return {
                    status: memory.call((e) => e.fidelogic_wasm_vault_remove_prf_slot, this.#handle ?? NO_HANDLE),
                };
            case "elapse":
                return { status: memory.call((e) => e.fidelogic_wasm_vault_elapse, request.delta) };
            case "listEntries":
                return this.#listEntries(memory);
            case "getSecretField":
                return this.#getSecretField(memory, new Uint8Array(request.entryId), request.field);
            case "upsertEntry":
                return this.#upsertEntry(memory, new Uint8Array(request.entryId), new Uint8Array(request.secret), request.now);
            case "deleteEntry":
                return { status: this.#deleteEntry(memory, new Uint8Array(request.entryId)) };
            case "seal":
                return this.#seal(memory, request.expectedEpoch);
            case "shutdown":
                return { status: this.#shutdown(memory) };
            default:
                request;
                throw new TypeError("未知の要求が原因で失敗しました。");
        }
    }
    /** Vault を作る。セッションを開いた Worker では、鍵導出で線形メモリを広げないように拒否する。 */
    #createVault(memory, password) {
        if (this.#handle !== undefined) {
            return { status: INVALID_STATE };
        }
        return readOutputs(memory, (scope, keep) => {
            const input = scope.input(password);
            const vault = scope.hostBuffer();
            const code = scope.hostBuffer();
            const status = memory.call((e) => e.fidelogic_wasm_vault_create, input.ptr, input.len, vault.outPtr, code.outPtr);
            if (status !== SUCCESS) {
                return { status };
            }
            return {
                status,
                output: keep(scope.copyHostBuffer(vault)),
                recoveryCode: keep(scope.copyHostBuffer(code)),
            };
        });
    }
    #open(memory, vault, timing) {
        if (this.#handle !== undefined) {
            return INVALID_STATE;
        }
        if (timing !== undefined) {
            // 設定は、開いているセッションが無い間だけ変えられる。
            const configured = memory.call((e) => e.fidelogic_wasm_vault_set_timing, timing.idleLimit, timing.reauthWindow, timing.failureLimit, timing.singleUse ? 1 : 0);
            if (configured !== SUCCESS) {
                return configured;
            }
        }
        return memory.scope((scope) => {
            const input = scope.input(vault);
            const out = scope.alloc(4);
            const status = memory.call((e) => e.fidelogic_wasm_vault_open, input.ptr, input.len, out.ptr);
            if (status === SUCCESS) {
                this.#handle = scope.readU32(out);
            }
            return status;
        });
    }
    /** 施錠中のセッションの Slot 1 の salt を取り出す。 */
    #prfSalt(memory) {
        return readOutputs(memory, (scope, keep) => {
            const out = scope.alloc(PRF_SALT_LEN);
            const status = memory.call((e) => e.fidelogic_wasm_vault_prf_salt, this.#handle ?? NO_HANDLE, out.ptr);
            return status === SUCCESS ? { status, output: keep(scope.copy(out)) } : { status };
        });
    }
    /** Slot 1 を追加する。`prfOutput` は Wasm が消去し、`salt` は変えない。 */
    #addPrfSlot(memory, prfOutput, salt) {
        return memory.scope((scope) => {
            const prf = scope.input(prfOutput);
            const saltInput = scope.input(salt);
            return memory.call((e) => e.fidelogic_wasm_vault_add_prf_slot, this.#handle ?? NO_HANDLE, prf.ptr, prf.len, saltInput.ptr, saltInput.len);
        });
    }
    #listEntries(memory) {
        return readOutputs(memory, (scope, keep) => {
            const slot = scope.hostBuffer();
            const status = memory.call((e) => e.fidelogic_wasm_vault_list_entries, this.#handle ?? NO_HANDLE, slot.outPtr);
            return status === SUCCESS ? { status, output: keep(scope.copyHostBuffer(slot)) } : { status };
        });
    }
    #getSecretField(memory, entryId, field) {
        return readOutputs(memory, (scope, keep) => {
            const id = scope.input(entryId);
            const slot = scope.hostBuffer();
            const status = memory.call((e) => e.fidelogic_wasm_vault_get_secret_field, this.#handle ?? NO_HANDLE, id.ptr, id.len, field, slot.outPtr);
            return status === SUCCESS ? { status, output: keep(scope.copyHostBuffer(slot)) } : { status };
        });
    }
    #upsertEntry(memory, entryId, fields, now) {
        return readOutputs(memory, (scope, keep) => {
            const id = scope.input(entryId);
            const input = scope.input(fields);
            const out = scope.alloc(ENTRY_ID_LEN);
            const status = memory.call((e) => e.fidelogic_wasm_vault_upsert_entry, this.#handle ?? NO_HANDLE, id.ptr, id.len, input.ptr, input.len, now, out.ptr);
            return status === SUCCESS ? { status, output: keep(scope.copy(out)) } : { status };
        });
    }
    #deleteEntry(memory, entryId) {
        return memory.scope((scope) => {
            const id = scope.input(entryId);
            return memory.call((e) => e.fidelogic_wasm_vault_delete_entry, this.#handle ?? NO_HANDLE, id.ptr, id.len);
        });
    }
    #seal(memory, expectedEpoch) {
        return readOutputs(memory, (scope, keep) => {
            const slot = scope.hostBuffer();
            const status = memory.call((e) => e.fidelogic_wasm_vault_seal, this.#handle ?? NO_HANDLE, expectedEpoch, slot.outPtr);
            return status === SUCCESS ? { status, output: keep(scope.copyHostBuffer(slot)) } : { status };
        });
    }
    /** セッションを施錠して破棄し、破棄の状態コードを返す。開いていない場合は成功とする。 */
    #shutdown(memory) {
        const handle = this.#handle;
        if (handle === undefined) {
            return SUCCESS;
        }
        // 解錠していないセッションの施錠は拒否されるため、結果は破棄で判定する。
        memory.call((e) => e.fidelogic_wasm_vault_lock, handle);
        const status = memory.call((e) => e.fidelogic_wasm_vault_destroy, handle);
        this.#handle = undefined;
        return status;
    }
    #post(response, transfer = []) {
        this.#endpoint.postMessage(response, transfer);
    }
}
/**
 * `endpoint` に届く要求を、1 件のセッションとして処理する。
 *
 * @param instantiate モジュールのインスタンス化。省略した場合は `WebAssembly.instantiate`。
 */
export function serveSession(endpoint, instantiate = (module, imports) => WebAssembly.instantiate(module, imports)) {
    const session = new Session(endpoint, instantiate);
    endpoint.listen({
        message: (data) => session.receive(data),
        failure: () => session.fail(),
    });
}
