/**
 * 線形メモリの走査の記録 (`memoryScanRecord.ts`) の整合のテスト。
 *
 * 記録を書き換えたときに、出力の形と件数がずれていないことを確かめる。
 * 期待する件数は、取得した出力を読んで手で数えた値である。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { classifyTest, parseSpecLine, summarizeRecord } from './memoryScan';
import { SCAN_RECORD } from './memoryScanRecord';
import { VAULT_SDK_BASE_PATH } from './vaultSdk';

/** ページが読み込む配布物のディレクトリ。 */
const SDK_DIRECTORY = new URL(
  `../../../../public${VAULT_SDK_BASE_PATH}`,
  import.meta.url,
);

describe('SCAN_RECORD', () => {
  test('全ての行を、出力の形式として解析できる。', () => {
    for (const raw of SCAN_RECORD.lines) {
      assert.ok(parseSpecLine(raw), `解析できない行: ${raw}`);
    }
  });

  test('テストは 15 件、組は 2 つで、全て成功している。', () => {
    const summary = summarizeRecord(SCAN_RECORD.lines);
    assert.equal(summary.tests, 15);
    assert.equal(summary.suites, 2);
    assert.equal(summary.passed, 15);
    assert.equal(summary.failed, 0);
  });

  test('出力の末尾の要約が宣べる件数と、行から数えた件数が一致する。', () => {
    const summary = summarizeRecord(SCAN_RECORD.lines);
    assert.equal(summary.declaredTests, summary.tests);
    assert.equal(summary.declaredPassed, summary.passed);
  });

  test('対照は 6 件、値が残らないことの確認は 8 件、準備の確認は 1 件である。', () => {
    const summary = summarizeRecord(SCAN_RECORD.lines);
    assert.equal(summary.controls, 6);
    assert.equal(summary.absences, 8);
    assert.equal(summary.tests - summary.controls - summary.absences, 1);
  });

  test('解錠中の DEK を検出する対照が、記録に含まれる。', () => {
    const titles = SCAN_RECORD.lines
      .map(parseSpecLine)
      .filter((line) => line?.kind === 'test')
      .map((line) => line!.title);
    const dekControl = titles.filter(
      (title) =>
        title.includes('DEK を検出') && classifyTest(title) === 'control',
    );
    assert.equal(dekControl.length, 1);
  });

  test('組の終了の行は、直前に同じ名前の組の開始の行がある。', () => {
    const open: string[] = [];
    for (const raw of SCAN_RECORD.lines) {
      const line = parseSpecLine(raw);
      if (line?.kind === 'suiteStart') {
        open.push(line.title);
      } else if (line?.kind === 'suiteEnd') {
        assert.equal(open.pop(), line.title);
      }
    }
    assert.deepEqual(open, []);
  });

  test('手元のビルドの Wasm は、Release の Wasm と別のバイナリとして記録している。', () => {
    assert.match(SCAN_RECORD.builtWasmSha256, /^[0-9a-f]{64}$/u);
    assert.match(SCAN_RECORD.releaseWasmSha256, /^[0-9a-f]{64}$/u);
    assert.notEqual(SCAN_RECORD.builtWasmSha256, SCAN_RECORD.releaseWasmSha256);
  });

  test('Release の Wasm のハッシュは、配信している integrity.json の値と一致する。', async () => {
    const integrity = JSON.parse(
      await readFile(new URL('integrity.json', SDK_DIRECTORY), 'utf8'),
    ) as Record<string, { sha256: string }>;
    assert.equal(
      SCAN_RECORD.releaseWasmSha256,
      integrity['vault.wasm']?.sha256,
    );
  });

  test('記録のタグの版は、Playground が読み込む配布物の版と一致する。', () => {
    const version = SCAN_RECORD.tag.replace(/^v/u, '');
    assert.ok(
      VAULT_SDK_BASE_PATH.endsWith(`/${version}/`),
      `${SCAN_RECORD.tag} と ${VAULT_SDK_BASE_PATH} が食い違っています。`,
    );
  });
});
