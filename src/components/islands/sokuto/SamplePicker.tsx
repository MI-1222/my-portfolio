import type { JSX } from 'preact';
import { SAMPLE_KINDS } from '../../../data/sokuto/samples';
import type { SokutoSample } from '../../../lib/sokuto/types';

interface SamplePickerProps {
  readonly samples: readonly SokutoSample[];
  readonly selectedId: string;
  readonly onSelect: (id: string) => void;
}

/**
 * 例文の選択。想定内、境界、想定外の 3 つに分けて並べる。
 * 例文は排他の選択のため、ラジオボタンにする。
 *
 * @returns 例文の選択の JSX 要素。
 */
export default function SamplePicker({
  samples,
  selectedId,
  onSelect,
}: SamplePickerProps): JSX.Element {
  return (
    <section
      class="min-w-0 space-y-4 rounded-xl border border-border-subtle bg-surface/80 p-5"
      aria-labelledby="sokuto-samples-heading"
    >
      <h2
        id="sokuto-samples-heading"
        class="font-mono text-sm font-semibold tracking-wide text-text-primary"
      >
        例文
      </h2>
      {SAMPLE_KINDS.map(({ kind, label, description }) => {
        const group = samples.filter((sample) => sample.kind === kind);
        if (group.length === 0) {
          return null;
        }
        return (
          <fieldset key={kind} class="min-w-0 space-y-2">
            <legend class="text-xs font-semibold text-text-primary">
              {label}
              <span class="ml-2 font-normal text-text-secondary">
                {description}
              </span>
            </legend>
            <div class="space-y-2">
              {group.map((sample) => (
                <label key={sample.id} class="relative block cursor-pointer">
                  <input
                    type="radio"
                    name="sokuto-sample"
                    value={sample.id}
                    checked={selectedId === sample.id}
                    onChange={() => onSelect(sample.id)}
                    class="peer sr-only"
                  />
                  <span class="block rounded-lg border border-border-subtle bg-surface-subtle/30 px-3 py-2 text-sm text-text-primary transition-colors peer-checked:border-accent-cyan peer-checked:bg-accent-cyan/10 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus-ring hover:border-border-strong">
                    {sample.title}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </section>
  );
}
