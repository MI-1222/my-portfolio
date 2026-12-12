/**
 * リクエストの本文を、上限のバイト数まで読む。
 * 上限を超える本文は、読み切る前に打ち切る (巨大な本文でメモリと CPU 時間を使わないため)。
 */

/** 読み取りの結果。上限を超えた場合は本文を返さない。 */
export type BodyReadResult = { ok: true; text: string } | { ok: false };

/**
 * 本文を UTF-8 の文字列として読む。
 *
 * - `Content-Length` が上限を超えていれば、本文を読まずに打ち切る。数値でない値は無視する。
 * - ヘッダーが無い、または偽っていても、読んだバイト数の合計が上限を超えた時点で打ち切る。
 *
 * @param request 対象のリクエスト。
 * @param maxBytes 本文の上限 (バイト)。
 * @returns 上限以内なら本文。超えたら `{ ok: false }`。
 */
export async function readBodyLimited(
  request: Request,
  maxBytes: number,
): Promise<BodyReadResult> {
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false };
  }
  if (request.body === null) {
    return { ok: true, text: '' };
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { ok: false };
    }
    text += decoder.decode(value, { stream: true });
  }
  return { ok: true, text: text + decoder.decode() };
}
