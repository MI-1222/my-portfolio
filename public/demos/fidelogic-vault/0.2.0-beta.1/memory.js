/**
 * Wasm の線形メモリの読み書きと、受け渡しに使う領域の寿命の管理。
 *
 * 線形メモリが拡張されると、以前に作ったビューは長さ 0 になり、書き込みは例外にならずに失われる。
 * そのため、ビューは保持せず、読み書きのたびに {@link viewOf} で作り直す。
 *
 * エクスポートは {@link LinearMemory.call} で呼ぶ。
 * エクスポートから例外が出ると、モジュールは後処理を終えずに停止しているため、
 * 同じインスタンスはそれ以後使わない。
 *
 * @example
 * ```ts
 * const bytes = memory.scope((scope) => {
 *   const input = scope.input(source);
 *   const output = scope.hostBuffer();
 *   const status = memory.call((e) => e.some_export, input.ptr, input.len, output.outPtr);
 *   return scope.copyHostBuffer(output);
 * });
 * ```
 */
const ERROR_MESSAGES = {
    allocationFailed: "Wasm の領域の確保に失敗しました。",
    deallocationFailed: "Wasm の領域の解放に失敗しました。",
    instanceDiscarded: "使用できなくなった Wasm のインスタンスへの操作に失敗しました。",
    scopeClosed: "終了したスコープへの操作に失敗しました。",
};
/** 線形メモリの操作の失敗。メッセージは種類ごとに固定で、可変の値を含まない。 */
export class LinearMemoryError extends Error {
    code;
    constructor(code) {
        super(ERROR_MESSAGES[code]);
        this.name = "LinearMemoryError";
        this.code = code;
    }
}
/** wasm32 のアドレス空間で表せる長さの上限。 */
const MAX_REGION_LEN = 0xffff_ffff;
/** 出力引数の大きさ。32 ビットのポインタと長さの組である。 */
const HOST_BUFFER_SLOT_LEN = 8;
/**
 * 現在の線形メモリの `[ptr, ptr + len)` を指すビューを作る。
 *
 * ビューは、次にエクスポートを呼ぶか確保するまでの間だけ使う。保持してはならない。
 *
 * @param ptr 先頭のアドレス。Wasm から渡る符号付きの値は、符号なしに直して扱う。
 * @param len バイト長。`ptr` と同じく符号なしに直して扱う。
 * @throws {RangeError} 範囲が線形メモリを超える場合。
 */
export function viewOf(memory, ptr, len) {
    return new Uint8Array(memory.buffer, ptr >>> 0, len >>> 0);
}
/** {@link MemoryScope} の実装。 */
class Scope {
    #owner;
    #memory;
    #discard;
    /** このスコープが確保した領域。 */
    #regions = [];
    /** 出力引数。指す領域も解放の対象である。 */
    #slots = [];
    #closed = false;
    constructor(owner, memory, discard) {
        this.#owner = owner;
        this.#memory = memory;
        this.#discard = discard;
    }
    alloc(len) {
        this.#assertUsable();
        // 範囲外の値は、Wasm の境界で別の長さに丸められるため、渡す前に拒否する。
        if (!Number.isInteger(len) || len < 0 || len > MAX_REGION_LEN) {
            throw new LinearMemoryError("allocationFailed");
        }
        if (len === 0) {
            return { ptr: 0, len: 0 };
        }
        const ptr = this.#owner.call((e) => e.fidelogic_wasm_alloc, len) >>> 0;
        if (ptr === 0) {
            throw new LinearMemoryError("allocationFailed");
        }
        const region = { ptr, len };
        this.#regions.push(region);
        return region;
    }
    input(bytes) {
        const region = this.alloc(bytes.length);
        viewOf(this.#memory, region.ptr, region.len).set(bytes);
        return region;
    }
    hostBuffer() {
        const slot = { outPtr: this.alloc(HOST_BUFFER_SLOT_LEN).ptr };
        this.#slots.push(slot);
        return slot;
    }
    copy(region) {
        this.#assertUsable();
        return viewOf(this.#memory, region.ptr, region.len).slice();
    }
    readU32(region) {
        this.#assertUsable();
        return this.#dataView(region.ptr, region.len).getUint32(0, true);
    }
    copyHostBuffer(slot) {
        this.#assertUsable();
        return this.copy(this.#readSlot(slot));
    }
    /**
     * スコープを終了し、出力引数が指す領域と、確保した領域を解放する。
     *
     * 途中で失敗しても残りの領域を処理し、最初の失敗を送出する。
     */
    close() {
        this.#closed = true;
        let failure;
        const attempt = (release) => {
            try {
                release();
            }
            catch (error) {
                failure ??= { error };
            }
        };
        // 出力引数の中身は、出力引数の領域を解放する前に読む。
        for (const slot of this.#slots) {
            attempt(() => {
                const output = this.#readSlot(slot);
                if (output.ptr !== 0 || output.len !== 0) {
                    this.#release(output);
                }
            });
        }
        for (const region of this.#regions.reverse()) {
            attempt(() => this.#release(region));
        }
        if (failure !== undefined) {
            throw failure.error;
        }
    }
    /** 領域を解放する。インスタンスが使えない場合は、モジュールを呼ばずに直接ゼロ消去する。 */
    #release(region) {
        if (this.#owner.discarded) {
            this.#wipe(region);
            return;
        }
        let status;
        try {
            status = this.#owner.call((e) => e.fidelogic_wasm_dealloc, region.ptr, region.len);
        }
        catch (error) {
            this.#wipe(region);
            throw error;
        }
        if (status !== 0) {
            // 解放の拒否は、確保の記録と食い違っていることを意味する。
            this.#discard();
            this.#wipe(region);
            throw new LinearMemoryError("deallocationFailed");
        }
    }
    /** モジュールを呼ばずに、領域をゼロで上書きする。 */
    #wipe(region) {
        try {
            viewOf(this.#memory, region.ptr, region.len).fill(0);
        }
        catch {
            // 停止したモジュールが残した範囲外の値は、消去の対象にできない。元の例外を優先する。
        }
    }
    #readSlot(slot) {
        const view = this.#dataView(slot.outPtr, HOST_BUFFER_SLOT_LEN);
        return { ptr: view.getUint32(0, true), len: view.getUint32(4, true) };
    }
    #dataView(ptr, len) {
        const bytes = viewOf(this.#memory, ptr, len);
        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
    #assertUsable() {
        if (this.#closed) {
            throw new LinearMemoryError("scopeClosed");
        }
        if (this.#owner.discarded) {
            throw new LinearMemoryError("instanceDiscarded");
        }
    }
}
/**
 * 1 つの Wasm インスタンスの線形メモリと、エクスポートの呼び出しを管理する。
 *
 * エクスポートから例外が出るか、解放が拒否されると、インスタンスは使えない状態になる。
 * この状態は戻らない。呼び出し元はインスタンスを捨てる (Worker で動かす場合は Worker を破棄する)。
 * モジュール内部の秘密は消去できないため、線形メモリごと手放す必要がある。
 */
export class LinearMemory {
    #exports;
    #discarded = false;
    constructor(exports) {
        this.#exports = exports;
    }
    /** インスタンスが使えない状態かどうか。 */
    get discarded() {
        return this.#discarded;
    }
    /**
     * エクスポートを呼び出す。
     *
     * @example
     * ```ts
     * const status = memory.call((e) => e.fidelogic_wasm_vault_lock, handle);
     * ```
     *
     * @param select 呼び出すエクスポートを選ぶ。呼び出しはしない。
     * @param args エクスポートの引数。
     * @returns エクスポートの戻り値。Wasm の `i32` は符号付きで返る。
     * @throws {LinearMemoryError} `instanceDiscarded`: インスタンスが使えない場合。
     * @throws エクスポートから出た例外は、種類によらずそのまま送出し、インスタンスを使えなくする。
     */
    call(select, ...args) {
        if (this.#discarded) {
            throw new LinearMemoryError("instanceDiscarded");
        }
        const exported = select(this.#exports);
        try {
            return exported(...args);
        }
        catch (error) {
            this.#discarded = true;
            throw error;
        }
    }
    /**
     * 領域の確保、引数の受け渡し、解放を 1 つにまとめて実行する。
     *
     * `body` が戻るか例外を送出すると、スコープの領域をゼロ消去して解放する。
     * インスタンスが使えなくなった場合は、モジュールを呼ばずに、スコープの領域を直接ゼロ消去する。
     * モジュール内部の複製は消去しない。
     *
     * @param body 同期の処理。非同期の処理を渡すと、最初の中断の時点で領域が解放される。
     * @returns `body` の戻り値。
     * @throws {LinearMemoryError} `instanceDiscarded`: 開始の時点でインスタンスが使えない場合。
     * @throws {LinearMemoryError} `deallocationFailed`: `body` が成功した後の解放が拒否された場合。
     * @throws `body` の例外はそのまま送出する。解放の失敗が重なる場合も、`body` の例外を優先する。
     */
    scope(body) {
        if (this.#discarded) {
            throw new LinearMemoryError("instanceDiscarded");
        }
        const scope = new Scope(this, this.#exports.memory, () => {
            this.#discarded = true;
        });
        let result;
        try {
            result = body(scope);
        }
        catch (error) {
            try {
                scope.close();
            }
            catch {
                // `body` の例外を優先する。解放の失敗はインスタンスの状態に反映されている。
            }
            throw error;
        }
        scope.close();
        return result;
    }
}
