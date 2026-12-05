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

/**
 * 入力文字列をコマンド名と引数配列に分割する。
 * 二重引用符または単一引用符で囲まれた空白を含む引数にも対応する。
 *
 * @param input ユーザーが入力したコマンドライン文字列。
 * @returns コマンド名と引数リストの組。
 */
export function tokenizeInput(input: string): {
  commandName: string;
  args: string[];
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { commandName: '', args: [] };
  }

  const regex = /[^\s"']+|"([^"]*)"|'([^']*)'/g;
  const tokens: string[] = [];
  let match: RegExpExecArray | null = null;

  while ((match = regex.exec(trimmed)) !== null) {
    if (match[1] !== undefined) {
      tokens.push(match[1]);
    } else if (match[2] !== undefined) {
      tokens.push(match[2]);
    } else {
      tokens.push(match[0]);
    }
  }

  const commandName = tokens[0]?.toLowerCase() || '';
  const args = tokens.slice(1);
  return { commandName, args };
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

  // 2単語目以降 (サブコマンド・引数) の補完。
  const command = findCommand(parts[0], commands);
  if (!command) {
    return { candidates: [] };
  }

  const currentArg = parts[parts.length - 1].toLowerCase();

  if (
    parts.length === 2 &&
    command.subCommands &&
    command.subCommands.length > 0
  ) {
    return matchCandidates(parts, command.subCommands, currentArg);
  }

  if (parts.length >= 3 && command.subCommandArgs) {
    const subCommandKey = parts[1].toLowerCase();
    const nestedArgs = command.subCommandArgs[subCommandKey];
    if (nestedArgs && nestedArgs.length > 0) {
      return matchCandidates(parts, nestedArgs, currentArg);
    }
  }

  return { candidates: [] };
}
