import type { CommandDefinition } from '../types';

/**
 * Tab補完候補の計算結果インターフェース。
 */
export interface CompletionResult {
  /** 補完後の入力文字列 (一意に確定した場合)。 */
  completedInput?: string;
  /** 一致した候補一覧 (複数ある場合)。 */
  candidates: string[];
}

/**
 * 収集されたエイリアス定義情報。
 */
export interface AliasEntry {
  /** エイリアス名。 */
  readonly alias: string;
  /** 展開先の正規コマンド名。 */
  readonly target: string;
  /** 対象コマンドの説明。 */
  readonly description: string;
}

/** 入力の分割の結果。 */
export interface TokenizedInput {
  /** 小文字にしたコマンド名。空の入力と、引用符が閉じていない入力では空文字列。 */
  commandName: string;
  /** 引数。引用符は取り除いた後の値。 */
  args: string[];
  /** 閉じていない引用符。このときは `commandName` と `args` を空にする。 */
  unclosedQuote?: '"' | "'";
}

/**
 * 入力文字列をコマンド名と引数配列に分割する。シェルに近い規則で分ける。
 *
 * - 空白 (タブを含む) で語を区切る。
 * - 二重引用符と単一引用符の中は、空白も含めて 1 語の一部にする。もう一方の引用符は文字として扱う。
 * - 引用符の前後に文字が続く場合は、つなげて 1 語にする (`--category="systems"` は `--category=systems`)。
 * - 単独の空の引用符 (`""`) は、空の語にする。
 * - バックスラッシュによるエスケープは扱わず、文字のまま残す (`"a\"b"` は閉じていない引用符になる)。
 *
 * @param input ユーザーが入力したコマンドライン文字列。
 * @returns コマンド名と引数。引用符が閉じていなければ、その引用符を `unclosedQuote` に入れる。
 */
export function tokenizeInput(input: string): TokenizedInput {
  const tokens: string[] = [];
  /** 組み立て中の語。`null` は語の外にいることを表す。 */
  let current: string | null = null;
  let quote: '"' | "'" | null = null;

  for (const char of input) {
    if (quote !== null) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current ??= '';
      continue;
    }
    if (/\s/.test(char)) {
      if (current !== null) {
        tokens.push(current);
        current = null;
      }
      continue;
    }
    current = (current ?? '') + char;
  }

  if (quote !== null) {
    return { commandName: '', args: [], unclosedQuote: quote };
  }
  if (current !== null) {
    tokens.push(current);
  }

  const commandName = tokens[0]?.toLowerCase() ?? '';
  return { commandName, args: tokens.slice(1) };
}

/**
 * コマンド名またはエイリアス名に一致するコマンド定義を探索する。
 *
 * @param commandName 探索対象のコマンド名またはエイリアス名 (大文字小文字を区別しない)。
 * @param commands コマンド定義一覧。
 * @returns 一致したコマンド定義。見つからない場合は `undefined`。
 */
export function findCommand(
  commandName: string,
  commands: readonly CommandDefinition[],
): CommandDefinition | undefined {
  const lower = commandName.toLowerCase();
  if (!lower) {
    return undefined;
  }

  return commands.find(
    (command) =>
      command.name.toLowerCase() === lower ||
      (command.aliases?.some((alias) => alias.toLowerCase() === lower) ??
        false),
  );
}

/**
 * コマンド定義一覧から登録済みのエイリアス一覧を抽出する。
 *
 * @param commands コマンド定義一覧。
 * @returns エイリアス定義の配列。
 */
export function collectAliases(
  commands: readonly CommandDefinition[],
): AliasEntry[] {
  const entries: AliasEntry[] = [];
  for (const command of commands) {
    if (!command.aliases) {
      continue;
    }
    for (const alias of command.aliases) {
      entries.push({
        alias,
        target: command.name,
        description: command.description,
      });
    }
  }
  return entries;
}

/**
 * `alias` コマンドの補完候補を、定義一覧に登録されたエイリアスから作り直す。
 * 候補を手書きにすると、エイリアスを増やしたときに古いまま残るため。
 *
 * @param commands コマンド定義一覧。
 * @returns `alias` の定義だけを、候補を差し替えた新しいオブジェクトにした一覧。ほかの定義は同じオブジェクトのまま。
 */
export function attachAliasCompletion(
  commands: readonly CommandDefinition[],
): CommandDefinition[] {
  const aliases = collectAliases(commands).map((entry) => entry.alias);
  return commands.map((command) =>
    command.name === 'alias' ? { ...command, subCommands: aliases } : command,
  );
}

/**
 * コマンド名とエイリアス名の重複なし候補リストを構築する。
 *
 * @param commands コマンド定義一覧。
 * @returns 補完候補のコマンド名・エイリアス名一覧。
 */
function listCommandTokens(commands: readonly CommandDefinition[]): string[] {
  const seen = new Set<string>();
  const tokens: string[] = [];

  for (const command of commands) {
    const names = [command.name, ...(command.aliases ?? [])];
    for (const token of names) {
      const lower = token.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        tokens.push(token);
      }
    }
  }

  return tokens;
}

/**
 * 候補リストから一意確定または一覧を返す。
 *
 * @param parts 分割済み入力トークン配列。
 * @param candidates 対象階層の候補一覧。
 * @param currentArg 現在入力中の末尾トークン (小文字)。
 * @returns 補完結果。
 */
function matchCandidates(
  parts: readonly string[],
  candidates: readonly string[],
  currentArg: string,
): CompletionResult {
  const matches = candidates.filter((candidate) =>
    candidate.toLowerCase().startsWith(currentArg),
  );

  if (matches.length === 1) {
    const newParts = [...parts.slice(0, -1), matches[0]];
    return {
      completedInput: newParts.join(' ') + ' ',
      candidates: matches,
    };
  }

  return { candidates: matches };
}

/**
 * 現在の入力文字列とコマンド定義一覧に基づいて Tab 自動補完を行う。
 *
 * @param currentInput 現在の入力中の文字列。
 * @param commands コマンド定義一覧。
 * @returns 補完結果情報。
 */
export function computeCompletionForCommands(
  currentInput: string,
  commands: readonly CommandDefinition[],
): CompletionResult {
  const trimmed = currentInput.trimStart();
  const parts = trimmed.split(/\s+/);

  // 1単語目 (コマンド名・エイリアス) の補完。
  if (parts.length === 1) {
    const prefix = parts[0].toLowerCase();
    const tokens = listCommandTokens(commands);
    const matches = tokens.filter((name) =>
      name.toLowerCase().startsWith(prefix),
    );

    if (matches.length === 1) {
      return {
        completedInput: matches[0] + ' ',
        candidates: matches,
      };
    }
    return {
      candidates: matches,
    };
  }

  // 2単語目と3単語目 (サブコマンド・引数) の補完。4単語目以降は補完しない。
  const command = findCommand(parts[0], commands);
  if (!command || parts.length > 3) {
    return { candidates: [] };
  }

  // 確定した語は、大文字で打たれていても定義の表記に直す。
  const commandToken =
    [command.name, ...(command.aliases ?? [])].find(
      (token) => token.toLowerCase() === parts[0].toLowerCase(),
    ) ?? parts[0];
  const currentArg = parts[parts.length - 1].toLowerCase();

  if (
    parts.length === 2 &&
    command.subCommands &&
    command.subCommands.length > 0
  ) {
    return matchCandidates(
      [commandToken, parts[1]],
      command.subCommands,
      currentArg,
    );
  }

  if (parts.length === 3 && command.subCommandArgs) {
    const subCommandKey = parts[1].toLowerCase();
    // `constructor` などの Object.prototype の名前を、候補の定義として引かないようにする。
    const nestedArgs = Object.hasOwn(command.subCommandArgs, subCommandKey)
      ? command.subCommandArgs[subCommandKey]
      : undefined;
    if (nestedArgs && nestedArgs.length > 0) {
      const subCommandToken =
        command.subCommands?.find(
          (token) => token.toLowerCase() === subCommandKey,
        ) ?? subCommandKey;
      return matchCandidates(
        [commandToken, subCommandToken, parts[2]],
        nestedArgs,
        currentArg,
      );
    }
  }

  return { candidates: [] };
}
