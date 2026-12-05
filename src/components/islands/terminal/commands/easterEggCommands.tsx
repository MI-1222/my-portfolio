import type { CommandDefinition, CommandContext } from '../types';

/**
 * ユーモアと技術スタックの深さを表現するイースターエッグコマンド群。
 */
export const easterEggCommands: CommandDefinition[] = [
  {
    name: 'neofetch',
    description: 'システム情報とASCIIアートロゴを表示する。',
    usage: 'neofetch',
    subCommands: ['--short'],
    handler: (_args: string[], context: CommandContext) => {
      const asciiLogo = `
      /\\
     /  \\       MI-1222 OS
    /\\   \\      -------------------
   /  \\   \\     OS: WebAssembly / Cloudflare Workers
  /    \\  /     Host: Apple M4 Max (Emulated)
 /  /\\  \\/      Kernel: Astro 5.x + Preact 11
/  /  \\  \\      Uptime: 2004-12-22 ~ Present
\\ /    \\ /      Shell: mi-sh v1.0.0
 \\______/       Languages: Rust, Go, TS, Lean 4
                Terminal: Interactive Web CLI [>_]
                Theme: Cyber Minimalist Slate
`;

      context.addLine({
        type: 'output',
        node: (
          <div class="py-1 font-mono text-xs leading-snug whitespace-pre text-accent-cyan">
            {asciiLogo}
          </div>
        ),
      });
    },
  },
  {
    name: 'sysinfo',
    description:
      'システム構成とランタイム情報を表示する (neofetchのエイリアス)。',
    usage: 'sysinfo',
    handler: (args: string[], context: CommandContext) => {
      const neofetch = easterEggCommands.find((c) => c.name === 'neofetch');
      neofetch?.handler(args, context);
    },
  },
  {
    name: 'sokuto',
    description:
      'sokuto 非自己回帰型判断推論エンジンのベンチマークをシミュレートする。',
    usage: 'sokuto [--bench]',
    subCommands: ['--bench', '--version', '--metrics'],
    handler: async (args: string[], context: CommandContext) => {
      context.setBusy(true);

      context.addLine({
        type: 'system',
        text: '[SIMULATION REPLAY] Initializing sokuto benchmark trace (Apple Silicon physical run)...',
      });

      await new Promise((resolve) => setTimeout(resolve, 200));

      context.addLine({
        type: 'output',
        text: '[1/3] Loading non-autoregressive decision model weights... OK (42.8 MB)',
      });

      await new Promise((resolve) => setTimeout(resolve, 250));

      context.addLine({
        type: 'output',
        text: '[2/3] Warming up KV-cache free parallel token evaluator... OK',
      });

      await new Promise((resolve) => setTimeout(resolve, 300));

      context.addLine({
        type: 'output',
        node: (
          <div class="my-1 space-y-1 rounded border border-border-subtle bg-surface/70 p-2 font-mono text-xs">
            <div class="font-bold text-accent-cyan">
              [3/3] Inference Benchmark Results:
            </div>
            <div class="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
              <div>
                <span class="block text-[10px] text-text-muted">
                  Deterministic Latency (p50)
                </span>
                <span class="font-bold text-accent-green">12.61 ms</span>
              </div>
              <div>
                <span class="block text-[10px] text-text-muted">
                  Expected Calibration Error (ECE)
                </span>
                <span class="font-bold text-accent-cyan">2.08 %</span>
              </div>
              <div>
                <span class="block text-[10px] text-text-muted">
                  Throughput
                </span>
                <span class="font-bold text-text-primary">79.3 req/s</span>
              </div>
              <div>
                <span class="block text-[10px] text-text-muted">Safety</span>
                <span class="text-accent-orange font-bold">Rust 2024</span>
              </div>
            </div>
            <div class="pt-1 text-[11px] text-text-secondary">
              STATUS: Non-autoregressive classification converged in single
              forward pass.
            </div>
          </div>
        ),
      });

      context.setBusy(false);
    },
  },
  {
    name: 'lean',
    description: 'Lean 4 / Mathlib 定理証明エンジンの検証サイクルを実行する。',
    usage: 'lean [--verify]',
    subCommands: ['--verify', 'prove', 'check'],
    handler: async (_args: string[], context: CommandContext) => {
      context.setBusy(true);

      context.addLine({
        type: 'system',
        text: '[SIMULATION REPLAY] Replaying Lean 4 interactive proof & LSP diagnostics trace...',
      });

      await new Promise((resolve) => setTimeout(resolve, 180));

      context.addLine({
        type: 'output',
        text: '⊢ ∀ (sys : PortfolioState), MemorySafe sys ∧ Deterministic sys',
      });

      await new Promise((resolve) => setTimeout(resolve, 200));

      context.addLine({
        type: 'output',
        text: '  tactic: intro sys',
      });

      await new Promise((resolve) => setTimeout(resolve, 180));

      context.addLine({
        type: 'output',
        text: '  tactic: apply And.intro <;> exact proof_by_construction',
      });

      await new Promise((resolve) => setTimeout(resolve, 220));

      context.addLine({
        type: 'output',
        node: (
          <div class="my-1 border-l-2 border-accent-purple bg-accent-purple/5 px-2 py-1 font-mono text-xs">
            <span class="font-bold text-accent-purple">
              Goals accomplished. Q.E.D. ✓
            </span>
            <div class="text-[11px] text-text-secondary">
              All formal propositions verified with 0 axioms added.
            </div>
          </div>
        ),
      });

      context.setBusy(false);
    },
  },
  {
    name: 'fidelogic-vault',
    description:
      'fidelogic-vault (v0.2.0-beta.1) の CI 監査ゲートをシミュレートする。',
    usage: 'fidelogic-vault [--audit]',
    subCommands: ['--audit'],
    handler: async (_args: string[], context: CommandContext) => {
      context.setBusy(true);

      context.addLine({
        type: 'system',
        text: '[SIMULATION REPLAY] Replaying fidelogic-vault v0.2.0-beta.1 CI audit summary...',
      });

      await new Promise((resolve) => setTimeout(resolve, 180));

      context.addLine({
        type: 'output',
        text: '[1/5] scripts/ci/check_proofs.sh',
      });
      context.addLine({
        type: 'output',
        text: '  ==> Building all Rocq proof theories via Dune... (Rocq 9.3.0)',
      });
      context.addLine({
        type: 'output',
        text: '  ==> Auditing 354 theorems in proofs/audited_theorems.json (354/354 sound: true)',
      });
      context.addLine({
        type: 'output',
        text: '  ==> [SUCCESS] The Rocq proofs build and the registered theorems pass the axiom audit.',
      });

      await new Promise((resolve) => setTimeout(resolve, 200));

      context.addLine({
        type: 'output',
        text: '[2/5] scripts/ci/check_wasm_size.sh (wasm-opt -Oz)',
      });
      context.addLine({
        type: 'output',
        text: '  profile-vault (production): Raw 141,865 B (< 225,280 B) PASS | Wire 54,432 B (< 71,680 B) PASS',
      });
      context.addLine({
        type: 'output',
        text: '  profile-lite  (production): Raw   1,123 B (<  70,000 B) PASS | Wire    669 B (< 25,600 B) PASS',
      });

      await new Promise((resolve) => setTimeout(resolve, 180));

      context.addLine({
        type: 'output',
        text: '[3/5] scripts/ci/check_wasm_features.sh (ALLOWED: mvp,sign-extension,bulk-memory)',
      });
      context.addLine({
        type: 'output',
        text: '  ==> [SUCCESS] All target Wasm binaries (inspection and production builds) stay within the allowed Wasm features.',
      });

      await new Promise((resolve) => setTimeout(resolve, 200));

      context.addLine({
        type: 'output',
        text: '[4/5] scripts/ci/check_zeroize_dse.sh & check_dummy_slot_dce.sh',
      });
      context.addLine({
        type: 'output',
        text: '  ==> [SUCCESS] Verified zeroize store instructions are preserved across all target Wasm binaries (inspection and production builds).',
      });
      context.addLine({
        type: 'output',
        text: '  ==> [SUCCESS] Verified dummy slot crypto operations (Argon2id, HKDF, AEAD, Zeroize) are preserved in the Wasm inspection and production builds.',
      });

      await new Promise((resolve) => setTimeout(resolve, 220));

      context.addLine({
        type: 'output',
        text: '[5/5] scripts/ci/check_constant_time.sh',
      });
      context.addLine({
        type: 'output',
        text: '  ==> [SUCCESS] All target Wasm binaries passed constant-time and floating-point inspection (inspection and production builds).',
      });

      context.addLine({
        type: 'output',
        node: (
          <div class="my-1 space-y-1 rounded border border-border-subtle bg-surface/70 p-2 font-mono text-xs">
            <div class="font-bold text-accent-cyan">
              CI Audit Summary (v0.2.0-beta.1):
            </div>
            <div class="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
              <div>
                <span class="block text-[10px] text-text-muted">
                  Audited Theorems
                </span>
                <span class="font-bold text-accent-green">354 / 354 sound</span>
              </div>
              <div>
                <span class="block text-[10px] text-text-muted">
                  Vault Wasm Size
                </span>
                <span class="font-bold text-accent-cyan">
                  138.5 KiB (53.2 KiB br)
                </span>
              </div>
              <div>
                <span class="block text-[10px] text-text-muted">
                  WAT Static Gates
                </span>
                <span class="font-bold text-text-primary">
                  DSE / DCE / CT / Features
                </span>
              </div>
              <div>
                <span class="block text-[10px] text-text-muted">Tests</span>
                <span class="font-bold text-accent-purple">
                  Rust 1,051 / SDK 1,751
                </span>
              </div>
            </div>
            <div class="pt-1 text-[11px] text-text-secondary">
              Note: timing / JIT / Spectre / JS layer are outside Wasm static
              guarantees.
            </div>
          </div>
        ),
      });

      context.setBusy(false);
    },
  },
  {
    name: 'curl',
    description: '指定されたURLまたはリソースの内容を取得する。',
    usage: 'curl [-sL] <url|resume>',
    subCommands: ['resume', '/api/resume', 'https://mi1222.dev'],
    handler: (args: string[], context: CommandContext) => {
      const target = args.find((a) => !a.startsWith('-'))?.toLowerCase();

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
                RESUME BRIEF // MI-1222
              </div>
              <div class="text-text-secondary">
                - Education: Institute of Science Tokyo (formerly Tokyo Tech)
              </div>
              <div class="text-text-secondary">
                - Core Focus: Systems Programming, Non-autoregressive Inference,
                Edge Workers
              </div>
              <div class="text-text-secondary">
                - Primary Stack: Rust, Go, TypeScript, Lean 4, Astro
              </div>
              <div class="text-text-secondary">
                - Credentials: AP (Applied Information Technology Engineer), FE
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
    description: 'スーパーユーザー権限でコマンドを実行する。',
    usage: 'sudo <command>',
    handler: (args: string[], context: CommandContext) => {
      context.addLine({
        type: 'error',
        text: `Permission denied: guest is not in the sudoers file.This incident will be reported.`,
      });
    },
  },
  {
    name: 'matrix',
    description: 'マトリックス・デジタルレインをターミナル内に走らせる。',
    usage: 'matrix',
    handler: async (_args: string[], context: CommandContext) => {
      context.setBusy(true);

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
        await new Promise((resolve) => setTimeout(resolve, 80));
      }

      context.addLine({
        type: 'system',
        text: 'Wake up, Neo... The Matrix has you.',
      });

      context.setBusy(false);
    },
  },
  {
    name: 'rm',
    description: 'ファイルやディレクトリを削除する。',
    usage: 'rm [-rf] <path>',
    handler: (args: string[], context: CommandContext) => {
      if (args.includes('/') || args.includes('-rf') || args.includes('.')) {
        context.addLine({
          type: 'error',
          text: "rm: refusing to remove '/': protected by Cloudflare Workers and Rust memory safety.",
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
