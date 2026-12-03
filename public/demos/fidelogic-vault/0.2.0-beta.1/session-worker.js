/**
 * 1 件のセッションを担う Worker を、メインスレッドから扱う。
 *
 * 1 つの {@link SessionWorker} は 1 つの Worker を持ち、Worker を使い回さない。
 * 施錠するか Worker が故障すると、Worker を停止して終わる。続けて使う場合は、新しく開始する。
 * 停止した Worker の線形メモリは、後の Worker に引き継がれない。
 * Vault の作成 ({@link SessionWorker.createVault}) は、専用の Worker を起動して停止する。
 *
 * Worker は UI の応答性と、線形メモリの寿命の分離のための仕組みである。
 * 同一オリジンで動く他のスクリプトからの保護にはならない。
 *
 * @example
 * ```ts
 * const created = await SessionWorker.createVault({ module }, newPasswordBytes);
 *
 * const session = await SessionWorker.start({ module });
 * try {
 *   await session.open(vaultBytes);
 *   const status = await session.unlockPassword(passwordBytes);
 *   // `fields` は、変更するフィールドの列である。長さ 0 の識別子は追加を表す。
 *   await session.upsertEntry(new Uint8Array(0), fields, now);
 *   const sealed = await session.seal(storedEpoch);
 * } finally {
 *   await session.lock();
 * }
 * ```
 */
import { assertObject } from "./arguments.js";
const ERROR_MESSAGES = {
    startFailed: "Worker の開始に失敗しました。",
    crashed: "Worker の故障が原因で失敗しました。",
    closed: "終了したセッションへの要求に失敗しました。",
    lockNotConfirmed: "施錠と破棄の確認に失敗しました。",
    allocationFailed: "Wasm の領域の確保に失敗しました。",
    timedOut: "応答の上限時間の経過が原因で失敗しました。",
};
/** Worker を介した操作の失敗。メッセージは種類ごとに固定で、原因の例外や可変の値を含まない。 */
export class SessionWorkerError extends Error {
    code;
    constructor(code) {
        super(ERROR_MESSAGES[code]);
        this.name = "SessionWorkerError";
        this.code = code;
    }
}
/**
 * 上限の時間の指定を調べる。いずれも、省略するか 0 以上 2,147,483,647 以下の整数にする。
 *
 * @throws {RangeError} 範囲外の指定がある場合。
 */
export function assertTimeouts(options) {
    for (const [name, message] of TIMEOUT_MESSAGES) {
        const value = options[name];
        if (value !== undefined &&
            !(Number.isInteger(value) &&
                value >= 0 &&
                value <= MAX_TIMER_DELAY_MS)) {
            throw new RangeError(message);
        }
    }
}
const DEFAULT_LOCK_TIMEOUT_MS = 10_000;
const DEFAULT_START_TIMEOUT_MS = 10_000;
const DEFAULT_CREATE_TIMEOUT_MS = 10_000;
/** `now` と世代の引数 (`u64`) の上限。 */
const MAX_U64 = 0xffffffffffffffffn;
/** タイマーが受け付ける遅延の上限。超える値は、すぐに経過した扱いになる。 */
const MAX_TIMER_DELAY_MS = 2_147_483_647;
/** 上限の時間の指定の名前と、範囲外の場合のメッセージ。 */
const TIMEOUT_MESSAGES = [
    ["lockTimeoutMs", "施錠の上限の指定が範囲外です。"],
    ["startTimeoutMs", "開始の上限の指定が範囲外です。"],
    ["createTimeoutMs", "作成の上限の指定が範囲外です。"],
];
const SUCCESS = 0;
/**
 * 同じディレクトリの `worker.js` を、ES モジュールの Worker として起動する。
 *
 * URL と生成の式は、バンドラーが Worker の入口を見つけられるように、この形のまま書く。
 */
export function createModuleWorker() {
    const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    return {
        postMessage: (message, transfer) => worker.postMessage(message, transfer),
        listen(listener) {
            worker.onmessage = (event) => listener.message(event.data);
            worker.onmessageerror = () => listener.failure();
            worker.onerror = (event) => {
                // 例外の内容を、親のグローバルスコープへ伝えない。
                event.preventDefault();
                listener.failure();
            };
        },
        terminate: () => worker.terminate(),
    };
}
/** 通知に含まれる値の領域を消去する。使わない通知にも適用する。 */
function wipeOutputs(data) {
    const reply = data;
    for (const value of [reply?.output, reply?.recoveryCode]) {
        if (value instanceof ArrayBuffer) {
            new Uint8Array(value).fill(0);
        }
    }
}
/**
 * 秘密を長さの合う領域へ複製し、呼び出し元の配列をゼロで上書きする。ビューの範囲だけを複製する。
 *
 * @param prepare 複製の前の処理。例外を送出した場合は、秘密を複製せずに消去する。
 *   秘密と同じ領域を指す値は、消去の前にここで複製する。
 * @returns 秘密の複製と、`prepare` の戻り値。
 */
function takeSecret(input, prepare) {
    try {
        const prepared = prepare();
        return [new Uint8Array(input).buffer, prepared];
    }
    finally {
        input.fill(0);
    }
}
/** `u64` の引数を調べる。範囲外の値は、Wasm の境界で下位 64 ビットに切り詰められる。 */
function assertU64(value) {
    if (typeof value !== "bigint" || value < 0n || value > MAX_U64) {
        throw new RangeError("64 ビット符号なし整数の指定が範囲外です。");
    }
}
function terminateQuietly(port) {
    try {
        port?.terminate();
    }
    catch {
        // 停止の失敗は、呼び出し元へ返す失敗を置き換えない。
    }
}
/**
 * 1 件のセッションを担う Worker。{@link SessionWorker.start} で作る。
 *
 * 各操作は Wasm の状態コードを返す。状態コードが失敗でも、セッションは使い続けられる。
 * 要求は送った順に処理される。
 *
 * ```mermaid
 * stateDiagram-v2
 *   [*] --> running: start
 *   running --> locking: lock
 *   running --> crashed: 故障
 *   locking --> closed: 停止の応答、故障、上限の経過
 *   closed --> [*]
 *   crashed --> [*]
 * ```
 */
export class SessionWorker {
    #port;
    #lockTimeoutMs;
    #onExpired;
    #pending = new Map();
    #phase = "running";
    /** 解錠に成功し、期限の施錠をまだ知らされていない。 */
    #unlocked = false;
    #nextId = 1;
    #lockResult;
    #lockTimer;
    constructor(port, lockTimeoutMs, onExpired) {
        this.#port = port;
        this.#lockTimeoutMs = lockTimeoutMs;
        this.#onExpired = onExpired;
        port.listen({
            message: (data) => this.#receive(data),
            failure: () => this.#crash(),
        });
    }
    /**
     * Worker を起動し、モジュールを初期化する。
     *
     * 初期化の応答を `startTimeoutMs` まで待つ。超えた場合は Worker を停止して失敗する。
     *
     * @throws {TypeError} `options` がオブジェクトでない場合。Worker は起動しない。
     * @throws {RangeError} `lockTimeoutMs` か `startTimeoutMs` が範囲外の場合。Worker は起動しない。
     * @throws {SessionWorkerError} `startFailed`: 起動か初期化に失敗した場合と、上限の時間を超えた場合。
     */
    static async start(options) {
        assertObject(options);
        assertTimeouts(options);
        let port;
        let session;
        let timer;
        try {
            port = (options.createWorker ?? createModuleWorker)();
            const starting = new SessionWorker(port, options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS, options.onExpired);
            session = starting;
            timer = setTimeout(() => starting.#dispose("crashed", "crashed"), options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS);
            const reply = await starting.#send({ op: "init", module: options.module }, []);
            if (reply.status === SUCCESS) {
                return starting;
            }
        }
        catch {
            // 原因の例外は伝えない。
        }
        finally {
            clearTimeout(timer);
        }
        if (session === undefined) {
            terminateQuietly(port);
        }
        else {
            session.#dispose("crashed", "crashed");
        }
        throw new SessionWorkerError("startFailed");
    }
    /**
     * マスターパスワードから、エントリの無い新しい Vault を作る。
     *
     * 作成のための Worker を起動し、結果によらず停止してから戻る。セッションは開かない。
     * 続けて使う場合は、{@link SessionWorker.start} と {@link SessionWorker.open} で読み込む。
     * 初期化の応答は `startTimeoutMs`、作成の応答は初期化の後から `createTimeoutMs` まで待つ。
     *
     * @param password 正準化前のマスターパスワード (UTF-8)。結果によらず、呼び出しの中でゼロで上書きする。
     * @returns Wasm の状態コードと、成功した場合の Vault とリカバリーコード。
     *   パスワードが正準化で拒否された場合の状態コードは 2。
     * @throws {TypeError} `options` がオブジェクトでない場合。Worker は起動せず、パスワードは消去する。
     * @throws {RangeError} 上限の時間の指定が範囲外の場合。Worker は起動せず、パスワードは消去する。
     * @throws {SessionWorkerError} `startFailed`, `crashed`, `allocationFailed`, `timedOut`。
     */
    static async createVault(options, password) {
        // 指定の検査は `start` が行い、失敗した場合は複製を下で消去する。
        const [secret] = takeSecret(password, () => { });
        let worker;
        try {
            worker = await SessionWorker.start(options);
        }
        catch (error) {
            new Uint8Array(secret).fill(0);
            throw error;
        }
        const timer = setTimeout(() => worker.#dispose("closed", "timedOut"), options.createTimeoutMs ?? DEFAULT_CREATE_TIMEOUT_MS);
        try {
            const reply = await worker.#send({ op: "createVault", secret }, [secret]);
            const { status, output, recoveryCode } = reply;
            return {
                status,
                ...(output === undefined ? {} : { vault: new Uint8Array(output) }),
                ...(recoveryCode === undefined ? {} : { recoveryCode: new Uint8Array(recoveryCode) }),
            };
        }
        finally {
            clearTimeout(timer);
            worker.#dispose("closed", "closed");
        }
    }
    /**
     * Vault のバイト列を読み込み、施錠状態のセッションを開く。1 つの Worker で開けるのは 1 件である。
     *
     * @param vault Vault のバイト列。複製して渡し、配列は変更しない。
     * @param timing 時間に関する設定。開く前に Wasm へ渡す。省略した場合は、Wasm の既定 (自動施錠なし) のままである。
     * @returns Wasm の状態コード。すでに開いている場合は 5。設定が範囲外の場合は 2。
     * @throws {RangeError} `timing` の `idleLimit` か `reauthWindow` が `u64` の範囲外の場合。要求は送らない。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async open(vault, timing) {
        this.#assertRunning();
        if (timing !== undefined) {
            assertU64(timing.idleLimit);
            assertU64(timing.reauthWindow);
        }
        const buffer = new Uint8Array(vault).buffer;
        const reply = await this.#send({ op: "open", vault: buffer, ...(timing === undefined ? {} : { timing }) }, [buffer]);
        return reply.status;
    }
    /**
     * マスターパスワードで解錠する。
     *
     * @param password 正準化前のパスワード (UTF-8)。結果によらず、呼び出しの中でゼロで上書きする。
     * @returns Wasm の状態コード。認証の失敗は 4。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    unlockPassword(password) {
        return this.#credential("unlockPassword", password);
    }
    /**
     * リカバリーコードで解錠する。
     *
     * @param code 利用者が入力したコード (UTF-8)。結果によらず、呼び出しの中でゼロで上書きする。
     * @returns Wasm の状態コード。認証の失敗は 4。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    unlockRecoveryCode(code) {
        return this.#credential("unlockRecoveryCode", code);
    }
    /**
     * WebAuthn PRF の出力で解錠する。
     *
     * @param prfOutput PRF の出力 (32 バイト以上)。結果によらず、呼び出しの中でゼロで上書きする。
     * @returns Wasm の状態コード。長さの不正と、Slot 1 の不在や破損を含め、認証の失敗は 4。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    unlockPrf(prfOutput) {
        return this.#credential("unlockPrf", prfOutput);
    }
    /**
     * 解錠したセッションを、マスターパスワードで再認証する。
     *
     * @param password 正準化前のパスワード (UTF-8)。結果によらず、呼び出しの中でゼロで上書きする。
     * @returns Wasm の状態コード。認証の失敗は 4、解錠していない場合は 5。
     *   連続失敗が上限に達すると、4 を返したうえで施錠する (`onExpired` が呼ばれる)。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    reauthPassword(password) {
        return this.#credential("reauthPassword", password);
    }
    /**
     * 解錠したセッションを、リカバリーコードで再認証する。
     *
     * @param code 利用者が入力したコード (UTF-8)。結果によらず、呼び出しの中でゼロで上書きする。
     * @returns {@link SessionWorker.reauthPassword} と同じ。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    reauthRecoveryCode(code) {
        return this.#credential("reauthRecoveryCode", code);
    }
    /**
     * マスターパスワードを変える。直前の再認証からの経過が窓の中にある場合だけ実行する。
     *
     * 変更はセッションの中の Vault にだけ反映する。保存するバイト列は {@link SessionWorker.seal} で取り出す。
     *
     * @param password 新しいパスワード (UTF-8)。結果によらず、呼び出しの中でゼロで上書きする。
     * @returns Wasm の状態コード。再認証が無いか窓の外の場合、解錠していない場合は 5、
     *   パスワードが正準化で拒否された場合は 2。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    changePassword(password) {
        return this.#credential("changePassword", password);
    }
    /**
     * 施錠中のセッションの、Slot 1 の salt を取得する。PRF の評価の入力 (`eval.first`) に使う。
     *
     * @returns Wasm の状態コードと、成功した場合の salt。施錠状態でない場合と、Slot 1 が無いか使えない場合の状態コードは 5。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async prfSalt() {
        this.#assertRunning();
        const reply = await this.#send({ op: "prfSalt" }, []);
        return reply.output === undefined
            ? { status: reply.status }
            : { status: reply.status, salt: new Uint8Array(reply.output) };
    }
    /**
     * Slot 1 を追加する。既にある場合は置き換える。直前の再認証からの経過が窓の中にある場合だけ実行する。
     *
     * 変更はセッションの中の Vault にだけ反映する。保存するバイト列は {@link SessionWorker.seal} で取り出す。
     *
     * @param prfOutput PRF の出力 (32 バイト以上)。結果によらず、呼び出しの中でゼロで上書きする。
     * @param salt PRF の評価に使った salt (32 バイト)。複製して渡し、配列は変更しない。
     * @returns Wasm の状態コード。再認証が無いか窓の外の場合、解錠していない場合は 5、
     *   出力か salt の長さの不正は 2。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async addPrfSlot(prfOutput, salt) {
        const [secret, saltBuffer] = takeSecret(prfOutput, () => {
            this.#assertRunning();
            return new Uint8Array(salt).buffer;
        });
        const reply = await this.#send({ op: "addPrfSlot", secret, salt: saltBuffer }, [
            secret,
            saltBuffer,
        ]);
        return reply.status;
    }
    /**
     * Slot 1 を取り除く。直前の再認証からの経過が窓の中にある場合だけ実行する。
     *
     * 変更はセッションの中の Vault にだけ反映する。保存するバイト列は {@link SessionWorker.seal} で取り出す。
     *
     * @returns Wasm の状態コード。再認証が無いか窓の外の場合、解錠していない場合、
     *   取り除くと健全なスロットが残らない場合は 5。Slot 1 が無い場合は、Vault を変えずに成功する。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async removePrfSlot() {
        this.#assertRunning();
        const reply = await this.#send({ op: "removePrfSlot" }, []);
        return reply.status;
    }
    /**
     * 経過時間を Wasm に通知する。無操作の経過が上限以上になったセッションは、Wasm が施錠する。
     *
     * 施錠した場合は、この呼び出しの応答を渡した直後に、同期で `onExpired` が呼ばれる (この呼び出しの `await` が再開するより前になる)。
     *
     * @param delta 前回の通知からの経過 (ミリ秒)。
     * @returns Wasm の状態コード。
     * @throws {RangeError} `delta` が `u64` の範囲外の場合。要求は送らない。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async elapse(delta) {
        this.#assertRunning();
        assertU64(delta);
        const reply = await this.#send({ op: "elapse", delta }, []);
        return reply.status;
    }
    /**
     * 全エントリの要約を取得する。秘密のフィールドは、有無だけを含む。
     *
     * @returns Wasm の状態コードと、成功した場合の一覧。解錠していない場合の状態コードは 5。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async listEntries() {
        this.#assertRunning();
        const reply = await this.#send({ op: "listEntries" }, []);
        return reply.output === undefined
            ? { status: reply.status }
            : { status: reply.status, list: new Uint8Array(reply.output) };
    }
    /**
     * 1 件のエントリの秘密のフィールド 1 つを取得する。
     *
     * @param entryId エントリの識別子 (16 バイト)。
     * @param field `3` がパスワード、`5` が TOTP、`6` がメモ。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async getSecretField(entryId, field) {
        this.#assertRunning();
        const buffer = new Uint8Array(entryId).buffer;
        const reply = await this.#send({ op: "getSecretField", entryId: buffer, field }, [buffer]);
        return reply.output === undefined
            ? { status: reply.status }
            : { status: reply.status, value: new Uint8Array(reply.output) };
    }
    /**
     * エントリを追加または更新する。
     *
     * 変更はセッションの中の Vault にだけ反映する。保存するバイト列は {@link SessionWorker.seal} で取り出す。
     *
     * ユーザー名とパスワードは Wasm の中で PRECIS により正準化する。実装は RFC 8265 の一部である。
     *
     * ユーザー名 (`UsernameCaseMapped`) には、幅の写像、小文字化、完全な NFC (Unicode 18.0.0) を、この順に適用する。
     * 結果が安定するまで繰り返し、安定しない場合は拒否する。保存されるユーザー名は、渡した文字列と違う場合がある。
     * たとえば、全角の `ＡＬＩＣＥ` は `alice`、分解された `U+304B U+3099` は `U+304C` になる。
     *
     * RFC 8265 と異なる点は、次のとおりである。
     *
     * - 小文字化は、文字ごとの 1 対 1 の写像である。`toLowerCase()` と違い、`U+0130` は `i` になり、
     *   語末の `Σ` も `σ` になる (`ς` にならない)。
     * - Bidi 規則を適用しない。
     * - 禁止する文字は、制御文字、空白、サロゲート、私用領域、非文字などに限る。
     *   互換文字 (`Ⅳ` など) や記号 (`∞` など)、未割り当てのコードポイントは拒否しない。
     *
     * パスワード (`OpaqueString`) には、完全な NFC を適用する。
     *
     * @param entryId 更新するエントリの識別子 (16 バイト)。長さ 0 の場合は追加する。
     * @param fields `(tag u8 | len (符号なし LEB128) | value)` をタグの昇順に並べた列。
     *   タグは `1` (title)、`2` (username)、`3` (password)、`4` (url)、`5` (totp)、`6` (notes) で、値は UTF-8。
     *   無いフィールドは現在の値を保ち、長さ 0 の値はフィールドを削除する。
     *   秘密を含むため、結果によらず、呼び出しの中でゼロで上書きする。
     * @param now 現在時刻 (Unix 秒)。更新日時と、追加する場合の作成日時にする。
     * @returns Wasm の状態コードと、成功した場合の対象の識別子。
     *   入力の誤りと存在しないエントリの状態コードは 2、解錠していない場合は 5。
     * @throws {RangeError} `now` が `u64` の範囲外の場合。要求は送らない。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async upsertEntry(entryId, fields, now) {
        const [secret, entry] = takeSecret(fields, () => {
            this.#assertRunning();
            assertU64(now);
            return new Uint8Array(entryId).buffer;
        });
        const reply = await this.#send({ op: "upsertEntry", entryId: entry, secret, now }, [
            entry,
            secret,
        ]);
        return reply.output === undefined
            ? { status: reply.status }
            : { status: reply.status, entryId: new Uint8Array(reply.output) };
    }
    /**
     * エントリを 1 件削除する。変更はセッションの中の Vault にだけ反映する。
     *
     * @param entryId 削除するエントリの識別子 (16 バイト)。
     * @returns Wasm の状態コード。存在しないエントリは 2、解錠していない場合は 5。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async deleteEntry(entryId) {
        this.#assertRunning();
        const buffer = new Uint8Array(entryId).buffer;
        const reply = await this.#send({ op: "deleteEntry", entryId: buffer }, [buffer]);
        return reply.status;
    }
    /**
     * 世代を 1 つ進めた Vault のバイト列を取得する。
     *
     * 成功すると、セッションの世代も進み、次の保存では進めた後の世代を指定する。
     * 出力の保管に失敗した場合は、返した Vault を保管し直すか、セッションを開き直す。
     * `crashed` と `closed` で失敗した場合は結果を受け取れないため、保管先の内容から開き直す。
     *
     * @param expectedEpoch 保管先にある Vault の世代。セッションの世代と異なる場合は拒否する。
     * @returns Wasm の状態コードと、成功した場合の Vault。世代の不一致の状態コードは 6、解錠していない場合は 5。
     * @throws {RangeError} `expectedEpoch` が `u64` の範囲外の場合。要求は送らない。
     * @throws {SessionWorkerError} `closed`, `crashed`, `allocationFailed`。
     */
    async seal(expectedEpoch) {
        this.#assertRunning();
        assertU64(expectedEpoch);
        const reply = await this.#send({ op: "seal", expectedEpoch }, []);
        return reply.output === undefined
            ? { status: reply.status }
            : { status: reply.status, vault: new Uint8Array(reply.output) };
    }
    /**
     * セッションを施錠して破棄し、Worker を停止する。
     *
     * Worker が施錠と破棄の結果を返すまで待ってから停止する。上限の時間まで応答が無い場合は、
     * 応答を待たずに停止する。重複した呼び出しは、最初の呼び出しと同じ結果になる。
     *
     * @throws {SessionWorkerError} `lockNotConfirmed`: 施錠と破棄の成功を確認できない場合。Worker は停止している。
     */
    lock() {
        if (this.#phase === "crashed") {
            return Promise.reject(new SessionWorkerError("lockNotConfirmed"));
        }
        this.#lockResult ??= this.#shutdown();
        return this.#lockResult;
    }
    async #shutdown() {
        this.#phase = "locking";
        this.#lockTimer = setTimeout(() => this.#dispose("closed", "closed"), this.#lockTimeoutMs);
        let confirmed = false;
        try {
            const reply = await this.#send({ op: "shutdown" }, []);
            confirmed = reply.status === SUCCESS;
        }
        catch {
            // 故障と上限の経過は、確認の失敗として扱う。
        }
        this.#dispose("closed", "closed");
        if (!confirmed) {
            throw new SessionWorkerError("lockNotConfirmed");
        }
    }
    async #credential(op, input) {
        // 受け付けない状態では、秘密を複製しない。
        const [secret] = takeSecret(input, () => this.#assertRunning());
        const reply = await this.#send({ op, secret }, [secret]);
        if (reply.status === SUCCESS && op.startsWith("unlock")) {
            this.#unlocked = true;
        }
        return reply.status;
    }
    /** 期限か連続失敗による施錠を受けて、Worker を停止する。施錠は確認済みとして扱う。 */
    #expire() {
        if (this.#phase !== "running") {
            return;
        }
        this.#lockResult ??= Promise.resolve();
        this.#dispose("closed", "closed");
        try {
            this.#onExpired?.();
        }
        catch {
            // 通知先の例外で、施錠の処理を妨げない。
        }
    }
    /** 利用者の操作の要求を受け付けない状態の場合は、`closed` か `crashed` を送出する。 */
    #assertRunning() {
        if (this.#phase !== "running") {
            throw new SessionWorkerError(this.#phase === "crashed" ? "crashed" : "closed");
        }
    }
    #send(body, transfer) {
        const id = this.#nextId;
        this.#nextId += 1;
        return new Promise((resolve, reject) => {
            this.#pending.set(id, { resolve, reject });
            try {
                this.#port.postMessage({ ...body, id }, transfer);
            }
            catch {
                for (const buffer of transfer) {
                    // 送信できていない領域は、まだこちら側にある。
                    if (buffer.byteLength > 0) {
                        new Uint8Array(buffer).fill(0);
                    }
                }
                this.#crash();
            }
        });
    }
    #receive(data) {
        if (this.#phase === "closed" || this.#phase === "crashed") {
            wipeOutputs(data);
            return;
        }
        const response = data;
        if (response?.type === "reply" || response?.type === "allocationFailed") {
            const pending = this.#pending.get(response.id);
            if (pending !== undefined && response.type === "allocationFailed") {
                this.#pending.delete(response.id);
                pending.reject(new SessionWorkerError("allocationFailed"));
                return;
            }
            if (pending !== undefined && "status" in response && typeof response.status === "number") {
                this.#pending.delete(response.id);
                pending.resolve(response);
                if (response.locked === true && this.#unlocked) {
                    this.#expire();
                }
                return;
            }
        }
        // `fatal` の通知と、解釈できない通知は、故障として扱う。
        wipeOutputs(data);
        this.#crash();
    }
    #crash() {
        this.#dispose(this.#phase === "running" ? "crashed" : "closed", "crashed");
    }
    /** Worker を停止し、応答を待つ要求を `code` で失敗させる。2 回目以降は何もしない。 */
    #dispose(phase, code) {
        if (this.#phase === "closed" || this.#phase === "crashed") {
            return;
        }
        this.#phase = phase;
        clearTimeout(this.#lockTimer);
        terminateQuietly(this.#port);
        const pending = [...this.#pending.values()];
        this.#pending.clear();
        for (const request of pending) {
            request.reject(new SessionWorkerError(code));
        }
    }
}
