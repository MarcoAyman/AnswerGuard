/** The "Run on" control (spec decision 5): Auto, NVIDIA cloud or Local Ollama. A choice that cannot be used is
 * disabled and says why, in words, right under it. */

import { useId } from 'react';
import type { AskProvider } from '../api/types';
import { copy } from '../copy';
import type { RunOnOption } from '../model/runOn';
import { Glyph, type GlyphName } from './Glyph';
import css from './AskForm.module.css';

const GLYPH: Partial<Record<AskProvider, GlyphName>> = { nvidia: 'cloud', ollama: 'chip' };

export function RunOn({
  options,
  value,
  onChange,
}: {
  options: RunOnOption[];
  value: AskProvider;
  onChange(value: AskProvider): void;
}) {
  const id = useId();
  const reasons = options.map((o) => (o.enabled ? null : o.reason));
  // One reason for every choice (the snapshot) is said once, not three times.
  const shared = reasons.every((r) => r !== null && r === reasons[0]) ? reasons[0] : null;
  return (
    <fieldset className={css.runOn} data-testid="run-on">
      <legend className="datalabel">{copy.models.runOn}</legend>
      {options.map((o, i) => {
        const why = shared ? `${id}-all` : reasons[i] ? `${id}-${o.value}` : undefined;
        return (
          <div key={o.value} className={css.option}>
            <label className="choice">
              <input
                type="radio"
                name={id}
                value={o.value}
                checked={value === o.value}
                disabled={!o.enabled}
                aria-describedby={why}
                onChange={() => onChange(o.value)}
              />
              <span className={css.optionLabel}>
                {GLYPH[o.value] && <Glyph name={GLYPH[o.value] as GlyphName} />}
                {o.label}
              </span>
            </label>
            {!shared && reasons[i] && (
              <p id={why} className={css.why}>
                {reasons[i]}
              </p>
            )}
          </div>
        );
      })}
      {shared && (
        <p id={`${id}-all`} className={css.whyAll}>
          {shared}
        </p>
      )}
    </fieldset>
  );
}
