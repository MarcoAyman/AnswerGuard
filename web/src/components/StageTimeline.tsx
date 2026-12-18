/** The run's stages in order: what each one does in one sentence, whether it is done, how long it took and what it
 * counted. A running step carries a brass rule; nothing pulses or loops. */

import type { RunDetail } from '../api/types';
import { copy, runFailed, seconds } from '../copy';
import { providerBadge } from '../model/provider';
import { failingStep, stageTimeline } from '../model/runs';
import { Glyph } from './Glyph';
import { ProviderBadge } from './ProviderBadge';
import { STATUS_GLYPH } from './RunPicker';
import css from './StageTimeline.module.css';

export function StageTimeline({ detail }: { detail: RunDetail }) {
  const steps = stageTimeline(detail);
  const failing = failingStep(steps);
  return (
    <>
      <ol className={css.timeline}>
        {steps.map((step) => (
          <li key={step.name} className={css.step} data-testid="stage-step" data-status={step.status}>
            <span className={css.num}>{step.number}</span>
            <div className={css.body}>
              <h3 className={css.title}>{step.title}</h3>
              {step.sentences.map((sentence) => (
                <p key={sentence} className={css.sentence}>
                  {sentence}
                </p>
              ))}
              {(Object.keys(step.counts).length > 0 || step.provider) && (
                <p className={css.detail}>
                  {step.provider && <ProviderBadge badge={providerBadge(step.provider)} model={step.model} />}
                  {Object.entries(step.counts).map(([key, value]) => (
                    <code key={key}>
                      {key} <b>{value}</b>
                    </code>
                  ))}
                </p>
              )}
            </div>
            <p className={css.state}>
              <span className={css.word}>
                <Glyph name={STATUS_GLYPH[step.status]} size={14} />
                {copy.stageStatus[step.status]}
              </span>
              {step.durationS !== null && <code>{seconds(step.durationS)}</code>}
            </p>
          </li>
        ))}
      </ol>
      {failing && (
        <div className={css.error} data-testid="stage-error" role="alert">
          <p className={css.errorLead}>
            <Glyph name="stop" />
            {runFailed(failing.title)}
          </p>
          {detail.summary.error && (
            <p className={css.errorText}>
              <span className="datalabel">{copy.run.errorLabel}</span>
              <code>{detail.summary.error}</code>
            </p>
          )}
        </div>
      )}
    </>
  );
}
