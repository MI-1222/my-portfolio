/**
 * モデルのファイルの取得 (`wasmModelStore.ts`) のテスト。
 *
 * `fetch` と Cache Storage は、メモリ上の偽物に差し替える。
 * 期待値は、仕様 (検証に通ったものだけを保存する、など) から手で決める。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  hasCachedModelFile,
  loadModelFile,
  ModelLoadError,
  sha256Hex,
  type ModelCache,
  type ModelLoadProgress,
  type ModelStoreDependencies,
} from './wasmModelStore';
import type { WasmModelFileEntry } from './wasmManifest';

/** 検査用の内容。 */
const CONTENT = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) % 256);

function hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** 検査用のマニフェストの記述。`content` のサイズと SHA-256 を持つ。 */
function entryFor(content: Uint8Array): WasmModelFileEntry {
  return {
    name: 'model.onnx',
    url: 'https://huggingface.co/Example/model/resolve/0123456789abcdef0123456789abcdef01234567/model.onnx',
    size: content.length,
    sha256: hex(content),
  };
}

/** 本文を、指定した大きさの塊に分けて流す応答を作る。 */
function streamResponse(
  content: Uint8Array,
  chunkSize: number,
  init: ResponseInit = {},
  onCancel?: () => void,
): Response {
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= content.length) {
        controller.close();
        return;
      }
      controller.enqueue(content.slice(offset, offset + chunkSize));
      offset += chunkSize;
    },
    cancel() {
      onCancel?.();
    },
  });
  return new Response(body, init);
}

/** メモリ上の保存先。`put` で書いた内容を、新しい応答として返す。 */
class MemoryCache implements ModelCache {
  readonly store = new Map<string, Uint8Array>();
  putError: Error | null = null;
  deleted: string[] = [];

  async match(key: string): Promise<Response | undefined> {
    const bytes = this.store.get(key);
    return bytes === undefined ? undefined : new Response(bytes.slice());
  }

  async put(key: string, response: Response): Promise<void> {
    if (this.putError !== null) {
      throw this.putError;
    }
    this.store.set(key, new Uint8Array(await response.arrayBuffer()));
  }

  async delete(key: string): Promise<boolean> {
    this.deleted.push(key);
    return this.store.delete(key);
  }
}

/** 呼び出しを記録する依存を作る。 */
function dependencies(
  respond: (url: string, init: RequestInit | undefined) => Response,
  cache: ModelCache | null,
) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const deps: ModelStoreDependencies = {
    fetch: async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      return respond(url, init);
    },
    cache,
    sha256Hex: async (bytes) => hex(bytes),
  };
  return { deps, calls };
}

describe('sha256Hex', () => {
  test('既知の値 ("abc") の SHA-256 の算出に成功。', async () => {
    assert.equal(
      await sha256Hex(new TextEncoder().encode('abc')),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  test('空のバイト列の SHA-256 の算出に成功。', async () => {
    assert.equal(
      await sha256Hex(new Uint8Array()),
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  test('大きな配列の一部 (subarray) だけを対象にした算出に成功。', async () => {
    const whole = new TextEncoder().encode('xxabcxx');
    assert.equal(
      await sha256Hex(whole.subarray(2, 5)),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('loadModelFile: ダウンロード', () => {
  test('ダウンロード、検証、保存と、単調に増える進捗の通知に成功。', async () => {
    const cache = new MemoryCache();
    const entry = entryFor(CONTENT);
    const { deps, calls } = dependencies(
      () => streamResponse(CONTENT, 300),
      cache,
    );
    const progress: ModelLoadProgress[] = [];
    const result = await loadModelFile(entry, deps, {
      onProgress: (p) => progress.push(p),
    });

    assert.deepEqual(result.bytes, CONTENT);
    assert.equal(result.source, 'network');
    assert.equal(result.stored, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, entry.url);
    assert.equal(calls[0].init?.credentials, 'omit');
    assert.deepEqual(cache.store.get(entry.url), CONTENT);

    const download = progress.filter((p) => p.phase === 'download');
    assert.deepEqual(
      download.map((p) => p.loadedBytes),
      [300, 600, 900, 1000],
    );
    assert.ok(download.every((p) => p.totalBytes === 1000));
    assert.equal(progress.at(-1)?.phase, 'verify');
    assert.equal(progress.at(-1)?.loadedBytes, 1000);
  });

  test('保存先が無い環境での取得に成功 (保存はしない)。', async () => {
    const { deps } = dependencies(() => streamResponse(CONTENT, 1000), null);
    const result = await loadModelFile(entryFor(CONTENT), deps);
    assert.deepEqual(result.bytes, CONTENT);
    assert.equal(result.stored, false);
  });

  test('保存の失敗を許容した取得に成功。', async () => {
    const cache = new MemoryCache();
    cache.putError = new Error('QuotaExceededError');
    const { deps } = dependencies(() => streamResponse(CONTENT, 500), cache);
    const result = await loadModelFile(entryFor(CONTENT), deps);
    assert.deepEqual(result.bytes, CONTENT);
    assert.equal(result.stored, false);
    assert.equal(cache.store.size, 0);
  });

  test('HTTP の応答が成功でない場合に、種別 http で失敗 (保存しない)。', async () => {
    const cache = new MemoryCache();
    const { deps } = dependencies(
      () => new Response('not found', { status: 404 }),
      cache,
    );
    await assert.rejects(
      loadModelFile(entryFor(CONTENT), deps),
      (e: unknown) => e instanceof ModelLoadError && e.kind === 'http',
    );
    assert.equal(cache.store.size, 0);
  });

  test('本文が無い応答で、種別 http で失敗。', async () => {
    const { deps } = dependencies(
      () => new Response(null, { status: 200 }),
      null,
    );
    await assert.rejects(
      loadModelFile(entryFor(CONTENT), deps),
      (e: unknown) => e instanceof ModelLoadError && e.kind === 'http',
    );
  });

  test('本文が短い (途中で切れた) 場合に、種別 size で失敗 (保存しない)。', async () => {
    const cache = new MemoryCache();
    const { deps } = dependencies(
      () => streamResponse(CONTENT.slice(0, 999), 300),
      cache,
    );
    await assert.rejects(
      loadModelFile(entryFor(CONTENT), deps),
      (e: unknown) => e instanceof ModelLoadError && e.kind === 'size',
    );
    assert.equal(cache.store.size, 0);
  });

  test('本文が長い場合に、サイズを超えた時点で、種別 size で失敗し、受信を打ち切り。', async () => {
    let cancelled = false;
    const longer = new Uint8Array(1500);
    const { deps } = dependencies(
      () => streamResponse(longer, 400, {}, () => (cancelled = true)),
      null,
    );
    await assert.rejects(
      loadModelFile(entryFor(CONTENT), deps),
      (e: unknown) => e instanceof ModelLoadError && e.kind === 'size',
    );
    assert.equal(cancelled, true);
  });

  test('SHA-256 が異なる場合に、種別 integrity で失敗 (保存しない)。', async () => {
    const cache = new MemoryCache();
    const tampered = CONTENT.slice();
    tampered[10] ^= 0xff;
    const { deps } = dependencies(() => streamResponse(tampered, 250), cache);
    await assert.rejects(
      loadModelFile(entryFor(CONTENT), deps),
      (e: unknown) => e instanceof ModelLoadError && e.kind === 'integrity',
    );
    assert.equal(cache.store.size, 0);
  });

  test('中断の指定の fetch への受け渡しと、AbortError の再送出に成功。', async () => {
    const controller = new AbortController();
    const { deps, calls } = dependencies(() => {
      controller.abort();
      throw new DOMException('aborted', 'AbortError');
    }, null);
    await assert.rejects(
      loadModelFile(entryFor(CONTENT), deps, { signal: controller.signal }),
      (e: unknown) => e instanceof DOMException && e.name === 'AbortError',
    );
    assert.equal(calls[0].init?.signal, controller.signal);
  });
});

describe('loadModelFile: 呼び出しの作法', () => {
  test('fetch の、依存オブジェクトのメソッドとしてではなく、単独の関数としての呼び出しに成功。', async () => {
    const entry = entryFor(CONTENT);
    const deps: ModelStoreDependencies = {
      fetch: function (this: unknown) {
        assert.notEqual(this, deps);
        return Promise.resolve(streamResponse(CONTENT, 1000));
      } as typeof fetch,
      cache: null,
      sha256Hex: async (bytes) => hex(bytes),
    };
    const result = await loadModelFile(entry, deps);
    assert.equal(result.source, 'network');
  });

  test('中断済みの signal での呼び出しが、ダウンロードも保存済みの読み出しも行わず、AbortError で失敗。', async () => {
    const cache = new MemoryCache();
    const entry = entryFor(CONTENT);
    cache.store.set(entry.url, CONTENT.slice());
    const controller = new AbortController();
    controller.abort();
    const { deps, calls } = dependencies(
      () => streamResponse(CONTENT, 500),
      cache,
    );
    await assert.rejects(
      loadModelFile(entry, deps, { signal: controller.signal }),
      (e: unknown) => e instanceof DOMException && e.name === 'AbortError',
    );
    assert.equal(calls.length, 0);
  });

  test('受信の途中の失敗の、元の例外のままでの伝播に成功。', async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error('connection reset'));
      },
    });
    const { deps } = dependencies(() => new Response(body), null);
    await assert.rejects(
      loadModelFile(entryFor(CONTENT), deps),
      /connection reset/,
    );
  });
});

describe('loadModelFile: 保存済みの再利用', () => {
  test('保存済みで検証に通ったものの、ダウンロードなしでの再利用に成功。', async () => {
    const cache = new MemoryCache();
    const entry = entryFor(CONTENT);
    cache.store.set(entry.url, CONTENT.slice());
    const { deps, calls } = dependencies(() => {
      throw new Error('呼ばれてはならない。');
    }, cache);
    const result = await loadModelFile(entry, deps);
    assert.deepEqual(result.bytes, CONTENT);
    assert.equal(result.source, 'cache');
    assert.equal(result.stored, false);
    assert.equal(calls.length, 0);
  });

  test('保存済みの SHA-256 が異なる場合に、削除とダウンロードのやり直しに成功。', async () => {
    const cache = new MemoryCache();
    const entry = entryFor(CONTENT);
    const broken = CONTENT.slice();
    broken[0] ^= 0xff;
    cache.store.set(entry.url, broken);
    const { deps, calls } = dependencies(
      () => streamResponse(CONTENT, 500),
      cache,
    );
    const result = await loadModelFile(entry, deps);
    assert.equal(result.source, 'network');
    assert.deepEqual(cache.deleted, [entry.url]);
    assert.equal(calls.length, 1);
    assert.deepEqual(cache.store.get(entry.url), CONTENT);
  });

  test('保存済みのサイズが異なる場合に、削除とダウンロードのやり直しに成功。', async () => {
    const cache = new MemoryCache();
    const entry = entryFor(CONTENT);
    cache.store.set(entry.url, CONTENT.slice(0, 10));
    const { deps } = dependencies(() => streamResponse(CONTENT, 500), cache);
    const result = await loadModelFile(entry, deps);
    assert.equal(result.source, 'network');
    assert.deepEqual(cache.deleted, [entry.url]);
  });

  test('保存済みの読み出しに失敗した場合に、ダウンロードへの切り替えに成功。', async () => {
    const entry = entryFor(CONTENT);
    const cache: ModelCache = {
      match: async () => {
        throw new Error('storage error');
      },
      put: async () => {},
      delete: async () => true,
    };
    const { deps } = dependencies(() => streamResponse(CONTENT, 500), cache);
    const result = await loadModelFile(entry, deps);
    assert.equal(result.source, 'network');
  });
});

describe('hasCachedModelFile', () => {
  test('保存済み、未保存、保存先なしの判定に成功。', async () => {
    const entry = entryFor(CONTENT);
    const cache = new MemoryCache();
    assert.equal(await hasCachedModelFile(entry, cache), false);
    cache.store.set(entry.url, CONTENT);
    assert.equal(await hasCachedModelFile(entry, cache), true);
    assert.equal(await hasCachedModelFile(entry, null), false);
  });

  test('保存先の読み出しの失敗を false として扱う判定に成功。', async () => {
    const cache: ModelCache = {
      match: async () => {
        throw new Error('x');
      },
      put: async () => {},
      delete: async () => true,
    };
    assert.equal(await hasCachedModelFile(entryFor(CONTENT), cache), false);
  });
});
