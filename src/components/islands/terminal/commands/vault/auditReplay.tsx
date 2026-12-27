/** `fv audit` の、CI の監査の記録の再生。 */
import type { CommandContext } from '../../types';
import { vaultFigures } from '../../../../../data/projects';
import { VERSION_LABEL } from './shared';

/** CI監査ゲートのリプレイ出力を実行する。 */
export async function runAuditReplay(context: CommandContext): Promise<void> {
  context.setBusy(true);
  try {
    context.addLine({
      type: 'system',
      text: `[SIMULATION REPLAY] Replaying fidelogic-vault ${VERSION_LABEL} CI audit summary...`,
    });

    await context.wait(180);

    context.addLine({
      type: 'output',
      text: '[1/6] scripts/ci/check_proofs.sh',
    });
    context.addLine({
      type: 'output',
      text: '  ==> Building all Rocq proof theories via Dune... (Rocq 9.3.0)',
    });
    context.addLine({
      type: 'output',
      text: `  ==> Auditing registered theorems against kernel axioms... (${vaultFigures.auditedTheorems}/${vaultFigures.auditedTheorems} passed)`,
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] The Rocq proofs build and the registered theorems pass the axiom audit.',
    });

    await context.wait(200);

    context.addLine({
      type: 'output',
      text: '[2/6] scripts/ci/check_wasm_size.sh (wasm-opt -Oz)',
    });
    context.addLine({
      type: 'output',
      text: '  profile-vault (production): Raw 141,867 B (< 225,280 B) PASS | Wire 54,555 B (< 71,680 B) PASS',
    });
    context.addLine({
      type: 'output',
      text: '  profile-lite  (production): Raw   1,123 B (<  70,000 B) PASS | Wire    669 B (< 25,600 B) PASS',
    });

    await context.wait(180);

    context.addLine({
      type: 'output',
      text: '[3/6] scripts/ci/check_wasm_features.sh (ALLOWED: mvp,sign-extension,bulk-memory)',
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] All target Wasm binaries (inspection and production builds) stay within the allowed Wasm features.',
    });

    await context.wait(200);

    context.addLine({
      type: 'output',
      text: '[4/6] scripts/ci/check_wasm_exports.sh',
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] Production Wasm exports and imports match the allowlists.',
    });

    await context.wait(180);

    context.addLine({
      type: 'output',
      text: '[5/6] scripts/ci/check_zeroize_dse.sh & check_dummy_slot_dce.sh',
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] Verified zeroize store instructions are preserved across all target Wasm binaries (inspection and production builds).',
    });
    context.addLine({
      type: 'output',
      text: '  ==> [SUCCESS] Verified dummy slot crypto operations (Argon2id, HKDF, AEAD, Zeroize) are preserved in the Wasm inspection and production builds.',
    });

    await context.wait(220);

    context.addLine({
      type: 'output',
      text: '[6/6] scripts/ci/check_constant_time.sh',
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
            {`CI Audit Summary (${VERSION_LABEL}):`}
          </div>
          <div class="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
            <div>
              <span class="block text-[10px] text-text-muted">Axiom Audit</span>
              <span class="font-bold text-accent-green">
                {`${vaultFigures.auditedTheorems} / ${vaultFigures.auditedTheorems} pass`}
              </span>
            </div>
            <div>
              <span class="block text-[10px] text-text-muted">
                Vault Wasm Size
              </span>
              <span class="font-bold text-accent-cyan">
                {vaultFigures.wasmSize}
              </span>
            </div>
            <div>
              <span class="block text-[10px] text-text-muted">
                WAT Static Gates
              </span>
              <span class="font-bold text-text-primary">
                DSE / DCE / CT / Features / Exports
              </span>
            </div>
            <div>
              <span class="block text-[10px] text-text-muted">Tests</span>
              <span class="font-bold text-accent-purple">
                {`Rust ${vaultFigures.rustTests} / SDK ${vaultFigures.sdkTests}`}
              </span>
            </div>
          </div>
          <div class="pt-1 text-[11px] text-text-secondary">
            Note: timing / JIT / Spectre / JS layer are outside Wasm static
            guarantees. See &apos;fv scope&apos;.
          </div>
        </div>
      ),
    });
  } finally {
    context.setBusy(false);
  }
}
