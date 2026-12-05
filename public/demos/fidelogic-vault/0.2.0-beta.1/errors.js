/**
 * Wasm の状態コードを、公開の API のエラー型へ写す。
 *
 * メッセージは種類ごとに固定で、原因を推測できる文字列や可変の値を含まない。
 */
const ERROR_MESSAGES = {
    invalidParameter: "入力の誤りが原因で失敗しました。",
    executionFailed: "Vault の処理に失敗しました。",
    authenticationFailed: "Vault の解錠に失敗しました。",
    invalidState: "セッションの状態に合わない操作のため、失敗しました。",
    rollbackDetected: "Vault の世代の不一致を検知したため、保存に失敗しました。",
    systemError: "実行環境の失敗が原因で失敗しました。",
    unsupportedVersion: "非対応のフォーマットバージョンのため、読み込みに失敗しました。",
    internalError: "SDK の内部の不整合が原因で失敗しました。",
};
/** 状態コード 2 から 8 の種類。添字は状態コードから 2 を引いた値である。 */
const STATUS_CODES = [
    "invalidParameter",
    "executionFailed",
    "authenticationFailed",
    "invalidState",
    "rollbackDetected",
    "systemError",
    "unsupportedVersion",
];
/** Vault の操作の失敗。メッセージは種類ごとに固定で、原因の例外や可変の値を含まない。 */
export class VaultError extends Error {
    code;
    constructor(code) {
        super(ERROR_MESSAGES[code]);
        this.name = "VaultError";
        this.code = code;
    }
}
/**
 * 失敗の状態コードを {@link VaultError} にする。
 *
 * @param status 0 以外の状態コード。2 から 8 以外の値 (0 を含む) は `internalError` にする。
 */
export function vaultErrorOf(status) {
    const code = Number.isInteger(status) ? STATUS_CODES[status - 2] : undefined;
    return new VaultError(code ?? "internalError");
}
