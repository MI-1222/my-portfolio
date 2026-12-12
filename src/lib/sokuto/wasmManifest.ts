/**
 * WASM モードの配布物のマニフェスト (`public/demos/sokuto/<版>/manifest.json`) の型と検証。
 *
 * マニフェストは、sokuto-wasm、onnxruntime-web、モデルの組み合わせを版で固定する。
 * 読み込み側は、パスと URL をここで検証した値だけから作る。
 */

/** 同じオリジンで配るファイルの記述。 */
export interface WasmFileEntry {
  /** サイトのルートからのパス。`/demos/sokuto/` の配下。 */
  readonly path: string;
  /** サイズ (バイト)。 */
  readonly size: number;
  /** SHA-256 (小文字の 16 進数 64 桁)。 */
  readonly sha256: string;
}

/** 外部 (Hugging Face Hub) から取得するモデルのファイルの記述。 */
export interface WasmModelFileEntry {
  /** リポジトリの中のファイル名。 */
  readonly name: string;
  /** リビジョンを固定した取得先の URL。 */
  readonly url: string;
  /** サイズ (バイト)。 */
  readonly size: number;
  /** SHA-256 (小文字の 16 進数 64 桁)。 */
  readonly sha256: string;
}

/** WASM モードの配布物のマニフェスト。 */
export interface WasmManifest {
  readonly schemaVersion: 1;
  /** sokuto のリリースの版。 */
  readonly sokutoVersion: string;
  readonly pipeline: { readonly files: readonly WasmFileEntry[] };
  readonly onnxruntimeWeb: {
    readonly version: string;
    readonly files: readonly WasmFileEntry[];
  };
  readonly model: {
    /** Hugging Face Hub のリポジトリ (`<組織>/<名前>`)。 */
    readonly repository: string;
    /** コミットの SHA (40 桁の 16 進数)。 */
    readonly revision: string;
    readonly precision: 'fp32';
    readonly files: readonly WasmModelFileEntry[];
  };
}

/** マニフェストが仕様に合わないことを表す例外。 */
export class WasmManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WasmManifestError';
  }
}

/** 配布物を置くパスの接頭辞。 */
const DISTRIBUTION_ROOT = '/demos/sokuto/';

/** SHA-256 の形式 (小文字の 16 進数 64 桁)。 */
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** コミットの SHA の形式 (小文字の 16 進数 40 桁)。 */
const REVISION_PATTERN = /^[0-9a-f]{40}$/;

/** Hub のリポジトリ名の形式 (`<組織>/<名前>`)。 */
const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** 配布物のパスとして許す文字 (クエリやフラグメントを含めない)。 */
const PATH_PATTERN = /^\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/;

/** 版の形式。パスの要素として使うため、区切りや `..` を含めない。`onnxruntime-web` のディレクトリと重ならないよう、数字で始める。 */
const VERSION_PATTERN = /^[0-9][A-Za-z0-9_.-]*$/;

/** 配布物に必ず含めるファイル名。 */
const REQUIRED_PIPELINE_FILES = ['sokuto_wasm.js', 'sokuto_wasm_bg.wasm'];
const REQUIRED_RUNTIME_FILES = [
  'ort.wasm.min.mjs',
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
];
const REQUIRED_MODEL_FILES = [
  'model.onnx',
  'tokenizer.json',
  'calibration.json',
];

/** 値が、配列でないオブジェクトか。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 値を、配列でないオブジェクトとして取り出す。 */
function expectRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new WasmManifestError(`${label} がオブジェクトではありません。`);
  }
  return value;
}

/** 値を、空でない文字列として取り出す。 */
function expectString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new WasmManifestError(`${label} が空でない文字列ではありません。`);
  }
  return value;
}

/** サイズを検査する。正の安全な整数だけを受け付ける。 */
function expectSize(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new WasmManifestError(`${label} のサイズが正の整数ではありません。`);
  }
  return value;
}

/** SHA-256 を検査する。 */
function expectSha256(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SHA256_PATTERN.test(value)) {
    throw new WasmManifestError(
      `${label} の SHA-256 が小文字の 16 進数 64 桁ではありません。`,
    );
  }
  return value;
}

/** 値を配列として取り出す。 */
function expectArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new WasmManifestError(`${label} が配列ではありません。`);
  }
  return value;
}

/** 重複する要素が無いことを確かめる。 */
function assertUnique(keys: readonly string[], label: string): void {
  if (new Set(keys).size !== keys.length) {
    throw new WasmManifestError(`${label} に重複があります。`);
  }
}

/** パスの最後の要素。 */
function basenameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** 版を検査して返す。 */
function expectVersion(value: unknown, label: string): string {
  const version = expectString(value, label);
  if (!VERSION_PATTERN.test(version) || version.includes('..')) {
    throw new WasmManifestError(
      `${label} (${version}) が、パスの要素として使える版の形式ではありません。`,
    );
  }
  return version;
}

/**
 * 同じオリジンで配るファイルの一覧を検証する。
 * ファイルは、版のディレクトリ (`directory`) の直下に置く。
 */
function parseFileEntries(
  value: unknown,
  label: string,
  directory: string,
  requiredNames: readonly string[],
): readonly WasmFileEntry[] {
  const entries = expectArray(value, label).map((item, index) => {
    const where = `${label}[${index}]`;
    const record = expectRecord(item, where);
    const path = expectString(record.path, `${where}.path`);
    if (
      !path.startsWith(directory) ||
      !PATH_PATTERN.test(path) ||
      path.slice(directory.length).includes('/') ||
      path.split('/').some((part) => part === '..' || part === '.')
    ) {
      throw new WasmManifestError(
        `${where} のパス (${path}) が、${directory} の直下の正しいパスではありません。`,
      );
    }
    return {
      path,
      size: expectSize(record.size, where),
      sha256: expectSha256(record.sha256, where),
    };
  });
  assertUnique(
    entries.map((entry) => entry.path),
    `${label} のパス`,
  );
  const names = new Set(entries.map((entry) => basenameOf(entry.path)));
  for (const required of requiredNames) {
    if (!names.has(required)) {
      throw new WasmManifestError(`${label} に ${required} がありません。`);
    }
  }
  return entries;
}

/** モデルのファイルの一覧を検証する。URL は、リポジトリ、リビジョン、ファイル名から作る形だけを受け付ける。 */
function parseModelFileEntries(
  value: unknown,
  repository: string,
  revision: string,
): readonly WasmModelFileEntry[] {
  const entries = expectArray(value, 'model.files').map((item, index) => {
    const where = `model.files[${index}]`;
    const record = expectRecord(item, where);
    const name = expectString(record.name, `${where}.name`);
    if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(name)) {
      throw new WasmManifestError(
        `${where} の name (${name}) が、ファイル名として正しくありません。`,
      );
    }
    const url = expectString(record.url, `${where}.url`);
    const expectedUrl = `https://huggingface.co/${repository}/resolve/${revision}/${name}`;
    if (url !== expectedUrl) {
      throw new WasmManifestError(
        `${where} の URL が、リポジトリ、リビジョン、ファイル名から作る形 (${expectedUrl}) と異なります。`,
      );
    }
    return {
      name,
      url,
      size: expectSize(record.size, where),
      sha256: expectSha256(record.sha256, where),
    };
  });
  assertUnique(
    entries.map((entry) => entry.name),
    'model.files の name',
  );
  const names = new Set(entries.map((entry) => entry.name));
  for (const required of REQUIRED_MODEL_FILES) {
    if (!names.has(required)) {
      throw new WasmManifestError(`model.files に ${required} がありません。`);
    }
  }
  return entries;
}

/**
 * 未知の値をマニフェストとして検証する。
 *
 * 次の場合に {@link WasmManifestError} を投げる。
 * - 形が合わない、またはスキーマの版が 1 でない。
 * - 版が、パスの要素として使える形式でない。
 * - ファイルのパスが、版のディレクトリ (`/demos/sokuto/<版>/`、onnxruntime-web は `/demos/sokuto/onnxruntime-web/<版>/`)
 *   の直下でない、または `..` や `//` を含む。
 * - サイズが正の整数でない、SHA-256 が小文字の 16 進数 64 桁でない、パスや名前が重複している。
 * - 必須のファイルが無い。
 * - モデルの URL が、リポジトリ、リビジョン、ファイル名から作る形と異なる。
 *
 * @param value `JSON.parse` の結果など、検証前の値。
 * @returns 検証済みのマニフェスト。未知の項目は含めない。
 */
export function parseWasmManifest(value: unknown): WasmManifest {
  const root = expectRecord(value, 'マニフェスト');
  if (root.schemaVersion !== 1) {
    throw new WasmManifestError('schemaVersion が 1 ではありません。');
  }
  const sokutoVersion = expectVersion(root.sokutoVersion, 'sokutoVersion');

  const pipeline = expectRecord(root.pipeline, 'pipeline');
  const runtime = expectRecord(root.onnxruntimeWeb, 'onnxruntimeWeb');
  const model = expectRecord(root.model, 'model');
  const runtimeVersion = expectVersion(
    runtime.version,
    'onnxruntimeWeb.version',
  );

  const repository = expectString(model.repository, 'model.repository');
  if (
    !REPOSITORY_PATTERN.test(repository) ||
    repository.split('/').some((part) => part === '.' || part === '..')
  ) {
    throw new WasmManifestError(
      `model.repository (${repository}) が \`<組織>/<名前>\` の形ではありません。`,
    );
  }
  const revision = expectString(model.revision, 'model.revision');
  if (!REVISION_PATTERN.test(revision)) {
    throw new WasmManifestError(
      'model.revision が小文字の 16 進数 40 桁のコミットの SHA ではありません。',
    );
  }
  if (model.precision !== 'fp32') {
    throw new WasmManifestError('model.precision が fp32 ではありません。');
  }

  return {
    schemaVersion: 1,
    sokutoVersion,
    pipeline: {
      files: parseFileEntries(
        pipeline.files,
        'pipeline.files',
        `${DISTRIBUTION_ROOT}${sokutoVersion}/`,
        REQUIRED_PIPELINE_FILES,
      ),
    },
    onnxruntimeWeb: {
      version: runtimeVersion,
      files: parseFileEntries(
        runtime.files,
        'onnxruntimeWeb.files',
        `${DISTRIBUTION_ROOT}onnxruntime-web/${runtimeVersion}/`,
        REQUIRED_RUNTIME_FILES,
      ),
    },
    model: {
      repository,
      revision,
      precision: 'fp32',
      files: parseModelFileEntries(model.files, repository, revision),
    },
  };
}

/**
 * マニフェストのファイルの一覧から、ファイル名が一致する記述を返す。
 *
 * @param files ファイルの一覧。
 * @param basename パスの最後の要素。
 * @returns 記述。
 * @throws {WasmManifestError} 一致するファイルが無い場合。
 */
export function findFileEntry(
  files: readonly WasmFileEntry[],
  basename: string,
): WasmFileEntry {
  const entry = files.find((file) => basenameOf(file.path) === basename);
  if (entry === undefined) {
    throw new WasmManifestError(`${basename} がマニフェストにありません。`);
  }
  return entry;
}

/**
 * モデルのファイルの一覧から、名前が一致する記述を返す。
 *
 * @param files ファイルの一覧。
 * @param name リポジトリの中のファイル名。
 * @returns 記述。
 * @throws {WasmManifestError} 一致するファイルが無い場合。
 */
export function findModelFileEntry(
  files: readonly WasmModelFileEntry[],
  name: string,
): WasmModelFileEntry {
  const entry = files.find((file) => file.name === name);
  if (entry === undefined) {
    throw new WasmManifestError(`${name} がマニフェストにありません。`);
  }
  return entry;
}
