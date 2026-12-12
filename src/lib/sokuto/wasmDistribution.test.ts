/**
 * WASM モードの配布物 (`public/demos/sokuto/`) とマニフェストの一致のテスト。
 *
 * マニフェストに書いたサイズと SHA-256 が、置いたファイルと一致することを確かめる。
 * 配布物を置き換えたのにマニフェストを直し忘れる、または、ファイルが改ざん、破損することを検出する。
 * モデルは外部 (Hugging Face Hub) にあるため、ここでは確かめない。形式はマニフェストの検証 (`wasmManifest.ts`) が確かめる。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseWasmManifest } from './wasmManifest';

/** `public/` の絶対パス。 */
const PUBLIC_DIR = fileURLToPath(new URL('../../../public/', import.meta.url));

const MANIFEST_PATH = 'demos/sokuto/0.4.0-beta.2/manifest.json';

const manifest = parseWasmManifest(
  JSON.parse(readFileSync(`${PUBLIC_DIR}${MANIFEST_PATH}`, 'utf8')),
);

describe('WASM モードの配布物とマニフェストの一致', () => {
  const placedFiles = [
    ...manifest.pipeline.files,
    ...manifest.onnxruntimeWeb.files,
  ];

  test('配布物のファイルが、1 つ以上、マニフェストに載っている。', () => {
    assert.ok(placedFiles.length > 0);
  });

  for (const entry of placedFiles) {
    test(`${entry.path} のサイズと SHA-256 が、マニフェストと一致。`, () => {
      const bytes = readFileSync(`${PUBLIC_DIR}${entry.path.slice(1)}`);
      assert.equal(bytes.length, entry.size);
      assert.equal(
        createHash('sha256').update(bytes).digest('hex'),
        entry.sha256,
      );
    });
  }

  test('両方の配布物に、ライセンスの表記のファイルが載っている。', () => {
    for (const files of [
      manifest.pipeline.files,
      manifest.onnxruntimeWeb.files,
    ]) {
      const names = files.map((entry) => entry.path.split('/').pop());
      assert.ok(names.includes('LICENSE'), String(names));
      assert.ok(
        names.some((name) =>
          /^THIRD[-_]PARTY[-_](LICENSES|NOTICES)\.txt$/.test(name ?? ''),
        ),
        String(names),
      );
    }
  });
});
