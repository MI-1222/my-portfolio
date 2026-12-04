/**
 * 線形メモリの走査の記録。題材 (fidelogic-vault) の `memory-residue.test.ts` を手元で実行した出力である。
 *
 * 出力は加工しない。このページのブラウザは走査をせず、この記録を再生して見せるだけである。
 * 取得の条件と、Release の配布物との違いは、そのまま画面に出す。
 */

/** 記録の出所と、取得の条件。 */
export interface ScanRecord {
  /** `node:test` の spec 形式の出力。1 要素が 1 行で、加工していない。 */
  readonly lines: readonly string[];
  /** 実行したコマンド。題材のリポジトリの `packages/vault` で実行した。 */
  readonly command: string;
  /** 題材のリポジトリ。 */
  readonly repository: string;
  /** 取得したタグ。 */
  readonly tag: string;
  /** 取得したコミット (短縮形)。 */
  readonly commit: string;
  /** 取得した日。 */
  readonly recordedOn: string;
  /** 取得した環境。 */
  readonly environment: string;
  /** テストが読んだ、手元でビルドした本番ビルドの Wasm の SHA-256。 */
  readonly builtWasmSha256: string;
  /** このサイトが配信する、Release の `vault.wasm` の SHA-256。 */
  readonly releaseWasmSha256: string;
  /** 同じテストを含む、タグの時点の CI の実行。 */
  readonly ciRunUrl: string;
  /** 走査のテストのソース (タグの時点)。 */
  readonly testSourceUrl: string;
}

export const SCAN_RECORD: ScanRecord = {
  lines: [
    '▶ 線形メモリとヒープの残留',
    '  ✔ 3 つの Worker が停止し、停止の直前の線形メモリを複製済み (0.479125ms)',
    '  ✔ 鍵の計算は Vault の Slot 0 と Slot 2 の DEK の包みに一致 (対照) (0.27175ms)',
    '  ✔ BLAKE2b と SHA-256 の中間状態の実装は Node.js の計算に一致 (対照) (3.043959ms)',
    '  ✔ 解錠中の線形メモリでは DEK を検出 (走査の対照) (44.4585ms)',
    '  ✔ 埋め込んだ値を、すべての形で、区画の境界と末尾でも検出 (走査の対照) (5.481416ms)',
    '  ✔ 埋め込んだ末尾のブロックから、作業メモリの探索が出力を再計算 (探索の対照) (3.382541ms)',
    '  ✔ 作成の後の線形メモリに、秘密と鍵の断片が無い (77.742417ms)',
    '  ✔ 誤ったパスワードの後にパスワードで解錠し、全操作を行い、施錠と破棄をした後の線形メモリに、秘密と鍵の断片が無い (50.350667ms)',
    '  ✔ リカバリーコードで解錠し、一覧と取得の後に施錠と破棄をした後の線形メモリに、秘密と鍵の断片が無い (36.935625ms)',
    '  ✔ 解錠中の各操作の後の線形メモリに、DEK 以外の秘密と鍵の断片と、作業メモリのブロックが無い (0.178791ms)',
    '  ✔ 作成の後の線形メモリに、Slot 0 の KEK を再計算できる作業メモリのブロックが無い (132.433458ms)',
    '  ✔ 誤ったパスワードの後にパスワードで解錠し、全操作を行い、施錠と破棄をした後の線形メモリに、Slot 0 の KEK を再計算できる作業メモリのブロックが無い (192.208208ms)',
    '  ✔ 解錠中のヒープでは、対照の文字列と Wasm のインスタンスを検出 (ヒープの検査の対照) (33.37225ms)',
    '  ✔ 施錠と停止の後のヒープに、カナリアの文字列と Wasm のインスタンスが残らない (41.267ms)',
    '✔ 線形メモリとヒープの残留 (1614.3085ms)',
    '▶ 故障した Worker の線形メモリ',
    '  ✔ 解錠中に未知の要求で故障した Worker は、停止の直前に線形メモリの全体がゼロ (305.368958ms)',
    '✔ 故障した Worker の線形メモリ (305.541875ms)',
    'ℹ tests 15',
    'ℹ suites 2',
    'ℹ pass 15',
    'ℹ fail 0',
    'ℹ cancelled 0',
    'ℹ skipped 0',
    'ℹ todo 0',
    'ℹ duration_ms 2024.6635',
  ],
  command: 'node --test --test-reporter=spec test/memory-residue.test.ts',
  repository: 'MI-1222/fidelogic-vault',
  tag: 'v0.2.0-beta.1',
  commit: '25275d0',
  recordedOn: '2026-12-04',
  environment: 'macOS (arm64)、Node.js 24.15.0、Rust 1.100.0、wasm-opt 133',
  builtWasmSha256:
    '18841e994c2670bf117adb77a35ca1c831cce38a75d94d691985465e13994263',
  releaseWasmSha256:
    '800b30f14adddb985b2a12e2440a2ce6f29e0885d3cfa7b3b905d690ad59115c',
  ciRunUrl:
    'https://github.com/MI-1222/fidelogic-vault/actions/runs/47082964859',
  testSourceUrl:
    'https://github.com/MI-1222/fidelogic-vault/blob/v0.2.0-beta.1/packages/vault/test/memory-residue.test.ts',
};
