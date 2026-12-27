import type { CommandDefinition, CommandContext } from '../types';
import { profile } from '../../../../data/profile';
import { sokutoFigures } from '../../../../data/projects';
import {
  buildNeofetchInfoLines,
  formatNeofetchOutput,
  NEOFETCH_LOGO,
} from './neofetch';

/** `curl` の長い形のオプションのうち、次の引数を値として取るもの。 */
const CURL_LONG_OPTIONS_WITH_VALUE: ReadonlySet<string> = new Set([
  '--request',
  '--header',
  '--data',
  '--data-raw',
  '--data-binary',
  '--form',
  '--output',
  '--user-agent',
  '--user',
  '--referer',
  '--cookie',
  '--proxy',
  '--max-time',
  '--write-out',
  '--upload-file',
  '--cookie-jar',
  '--range',
]);

/** `curl` の短い形のオプションのうち、次の引数を値として取る文字。 */
const CURL_SHORT_OPTIONS_WITH_VALUE = 'XHdFoAuebxmwTcr';

/**
 * `curl` の引数が、次の引数を値として取るオプションかを判定する。
 * 短い形は左から読み、最初に値を取る文字が末尾にあれば次の引数を値とする (`-sX GET`)。
 * 値を取る文字の後に文字が続けば、それが値である (`-XGET`、`-HAccept:x`)。
 *
 * @param arg 判定する引数。
 * @returns 次の引数を値として取るなら `true`。
 */
function takesCurlValue(arg: string): boolean {
  if (arg.startsWith('--')) {
    return CURL_LONG_OPTIONS_WITH_VALUE.has(arg);
  }
  if (!arg.startsWith('-')) {
    return false;
  }
  for (let index = 1; index < arg.length; index += 1) {
    if (CURL_SHORT_OPTIONS_WITH_VALUE.includes(arg[index])) {
      return index === arg.length - 1;
    }
  }
  return false;
}

/**
 * `curl` の引数から、取得する対象 (URL やリソース名) を探す。
 * `-` で始まる引数と、値を取るオプション (`-X GET` など) の値を飛ばす。
 *
 * @param args コマンドの引数。
 * @returns 最初の対象。無ければ `undefined`。
 */
function findCurlTarget(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (takesCurlValue(arg)) {
      index += 1;
      continue;
    }
    if (!arg.startsWith('-')) {
      return arg;
    }
  }
  return undefined;
}

/** `sokuto` が受け付ける引数。どれも、指定が無い場合と同じ記録を出す。 */
const SOKUTO_ARGUMENTS = ['benchmark', '--bench'];

/** `sokuto` の使用方法。 */
const SOKUTO_USAGE = 'sokuto [benchmark | --bench]';

/**
 * ユーモアと技術スタックの深さを表現するイースターエッグコマンド群。
 */
export const easterEggCommands: CommandDefinition[] = [
  {
    name: 'neofetch',
    summary: 'システム情報とASCIIロゴ',
    aliases: ['sysinfo'],
    description: 'システム情報とASCIIアートロゴを表示する。',
    usage: 'neofetch',
    handler: (_args: string[], context: CommandContext) => {
      const output = formatNeofetchOutput(
        NEOFETCH_LOGO,
        buildNeofetchInfoLines(profile),
      );

      context.addLine({
        type: 'output',
        node: (
          <div
            role="region"
            aria-label="neofetch の出力"
            tabIndex={0}
            class="overflow-x-auto py-1 font-mono text-xs leading-snug whitespace-pre text-accent-cyan"
          >
            {output}
          </div>
        ),
      });
    },
  },
  {
    name: 'sokuto',
    summary: '推論ベンチマークの記録の再現',
    description:
      'sokuto のベンチマークの記録 (2026-12-04、Apple M4 Pro の CPU) を再現する。ブラウザでは推論しない。',
    usage: SOKUTO_USAGE,
    subCommands: SOKUTO_ARGUMENTS,
    handler: async (args: string[], context: CommandContext) => {
      // 引数は、無いか、再現の指定の 1 つだけを受け付ける。ほかのコマンドと同じく、大文字と小文字は区別しない。
      const rejectedArgument = SOKUTO_ARGUMENTS.includes(args[0]?.toLowerCase())
        ? args[1]
        : args[0];
      if (rejectedArgument !== undefined) {
        context.addLine({
          type: 'error',
          text: `sokuto: 指定できない引数 '${rejectedArgument}'。使用方法: ${SOKUTO_USAGE}`,
        });
        return;
      }

      context.setBusy(true);
      try {
        context.addLine({
          type: 'system',
          text: '[SIMULATION REPLAY] Replaying a recorded sokuto benchmark (2026-12-04, Apple M4 Pro CPU). No inference runs in this browser.',
        });

        await context.wait(200);

        context.addLine({
          type: 'output',
          text: '$ sokuto benchmark --scenario all --iterations 500',
        });

        await context.wait(250);

        context.addLine({
          type: 'output',
          text: `[1/3] INT8 ONNX models: Tier 1 (130M) ${sokutoFigures.int8ModelMib.tier1} MiB | Tier 2 (310M) ${sokutoFigures.int8ModelMib.tier2} MiB (file size, not resident memory)`,
        });

        await context.wait(300);

        context.addLine({
          type: 'output',
          node: (
            <div class="my-1 space-y-1 rounded border border-border-subtle bg-surface/70 p-2 font-mono text-xs">
              <div class="font-bold text-accent-cyan">
                [2/3] E2E latency p50 (median of 5 runs, 500 iterations each, 8
                threads):
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-left whitespace-nowrap">
                  <thead class="text-[10px] text-text-muted">
                    <tr>
                      <th class="pr-3 font-normal">Primitive</th>
                      <th class="pr-3 font-normal">Tier 1 (130M-INT8)</th>
                      <th class="font-normal">Tier 2 (310M-INT8)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td class="pr-3">Choice (K=3)</td>
                      <td class="pr-3 text-accent-green">
                        {sokutoFigures.choiceP50Ms.tier1} ms (77.6 dec/s)
                      </td>
                      <td class="text-accent-green">
                        {sokutoFigures.choiceP50Ms.tier2} ms (42.6 dec/s)
                      </td>
                    </tr>
                    <tr>
                      <td class="pr-3">Noul</td>
                      <td class="pr-3 text-accent-green">
                        12.16 ms (82.2 dec/s)
                      </td>
                      <td class="text-accent-green">22.31 ms (44.8 dec/s)</td>
                    </tr>
                    <tr>
                      <td class="pr-3">Score (K=5)</td>
                      <td class="pr-3 text-accent-green">
                        17.73 ms (56.4 dec/s)
                      </td>
                      <td class="text-accent-green">33.69 ms (29.7 dec/s)</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ),
        });

        await context.wait(250);

        context.addLine({
          type: 'output',
          node: (
            <div class="my-1 space-y-0.5 border-l-2 border-accent-coral bg-accent-coral/5 px-2 py-1 font-mono text-xs">
              <div class="font-bold text-accent-coral">[3/3] Known limits:</div>
              <div class="text-text-secondary">
                {`- Banking77-ja Choice (K=8, 770 questions): accuracy ${sokutoFigures.choiceAccuracy.tier1}% / ${sokutoFigures.choiceAccuracy.tier2}%, Adaptive ECE ${sokutoFigures.adaptiveEce.tier1}% / ${sokutoFigures.adaptiveEce.tier2}% (calibration is not sufficient)`}
              </div>
              <div class="text-text-secondary">
                - Noul does not read the direction of a question reliably. Use a
                2-option Choice for yes/no decisions.
              </div>
              <div class="text-text-secondary">
                - Latency on Linux and x86_64 is not measured.
              </div>
            </div>
          ),
        });
      } finally {
        context.setBusy(false);
      }
    },
  },
  {
    name: 'lean',
    summary: 'Lean 4 形式証明の検証ログ',
    description: 'Lean 4 / Mathlib 定理証明エンジンの検証サイクルを実行する。',
    simulated: true,
    usage: 'lean',
    handler: async (_args: string[], context: CommandContext) => {
      context.setBusy(true);
      try {
        context.addLine({
          type: 'system',
          text: '[DEMO] Lean 4 interactive proof & LSP diagnostics...',
        });

        await context.wait(180);

        context.addLine({
          type: 'output',
          text: '⊢ ∀ (sys : PortfolioState), MemorySafe sys ∧ Deterministic sys',
        });

        await context.wait(200);

        context.addLine({
          type: 'output',
          text: '  tactic: intro sys',
        });

        await context.wait(180);

        context.addLine({
          type: 'output',
          text: '  tactic: apply And.intro <;> exact proof_by_construction',
        });

        await context.wait(220);

        context.addLine({
          type: 'output',
          node: (
            <div class="my-1 border-l-2 border-accent-purple bg-accent-purple/5 px-2 py-1 font-mono text-xs">
              <span class="font-bold text-accent-purple">
                Goals accomplished. Q.E.D. ✓
              </span>
              <div class="text-[11px] text-text-secondary">
                実際の証明ではありません。
              </div>
            </div>
          ),
        });
      } finally {
        context.setBusy(false);
      }
    },
  },
  {
    name: 'curl',
    hidden: true,
    description: '指定されたURLまたはリソースの内容を取得する。',
    usage: 'curl [-sL] <url|resume>',
    subCommands: ['resume', '/api/resume'],
    handler: (args: string[], context: CommandContext) => {
      const target = findCurlTarget(args)?.toLowerCase();

      if (
        target === 'resume' ||
        target === '/api/resume' ||
        target === '/resume'
      ) {
        context.addLine({
          type: 'output',
          node: (
            <div class="space-y-1 rounded border border-border-subtle bg-surface/50 p-2 py-1 font-mono text-xs">
              <div class="border-b border-border-subtle pb-1 font-bold text-accent-cyan">
                RESUME BRIEF // {profile.handle}
              </div>
              <div class="text-text-secondary">
                - Education: {profile.affiliationEn}
              </div>
              <div class="text-text-secondary">
                - Core Focus: CLI Tooling, Backend APIs, Edge Web
              </div>
              <div class="text-text-secondary">
                - Primary Stack: {profile.coreLanguages.join(', ')}, Astro
              </div>
              <div class="text-text-secondary">
                - Credentials: {profile.credentialsEn.join(', ')}
              </div>
              <div class="pt-1 text-[11px] text-text-muted">
                Full timeline and history available at: /history
              </div>
            </div>
          ),
        });
        return;
      }

      context.addLine({
        type: 'error',
        text: `curl: (6) Could not resolve host: ${target || 'unknown'} (try: 'curl resume')`,
      });
    },
  },
  {
    name: 'sudo',
    hidden: true,
    description: 'スーパーユーザー権限でコマンドを実行する。',
    usage: 'sudo <command>',
    handler: (_args: string[], context: CommandContext) => {
      context.addLine({
        type: 'error',
        text: `Permission denied: guest is not in the sudoers file. This incident will be reported.`,
      });
    },
  },
  {
    name: 'matrix',
    hidden: true,
    description: 'マトリックス・デジタルレインをターミナル内に走らせる。',
    usage: 'matrix',
    handler: async (_args: string[], context: CommandContext) => {
      context.setBusy(true);
      try {
        const streamChars = '01アカサタナハマヤラワ0123456789ABCDEF';
        const generateRandomLine = (): string => {
          let line = '';
          for (let i = 0; i < 48; i++) {
            line += streamChars[Math.floor(Math.random() * streamChars.length)];
          }
          return line;
        };

        for (let i = 0; i < 6; i++) {
          context.addLine({
            type: 'matrix',
            text: generateRandomLine(),
          });
          await context.wait(80);
        }

        context.addLine({
          type: 'system',
          text: 'Wake up, Neo... The Matrix has you.',
        });
      } finally {
        context.setBusy(false);
      }
    },
  },
  {
    name: 'rm',
    hidden: true,
    description: 'ファイルやディレクトリを削除する。',
    usage: 'rm [-rf] <path>',
    handler: (args: string[], context: CommandContext) => {
      const targets = args.filter((arg) => !arg.startsWith('-'));
      if (targets.length === 0) {
        context.addLine({
          type: 'error',
          text: 'rm: missing operand (usage: rm [-rf] <path>)',
        });
        return;
      }
      const protectedTarget = targets.find((target) =>
        ['/', '/*', '.', '..', '~'].includes(target),
      );
      if (protectedTarget) {
        context.addLine({
          type: 'error',
          text: `rm: refusing to remove '${protectedTarget}': protected by Cloudflare Workers and Rust memory safety.`,
        });
        return;
      }
      context.addLine({
        type: 'error',
        text: 'rm: Read-only virtual filesystem.',
      });
    },
  },
];
