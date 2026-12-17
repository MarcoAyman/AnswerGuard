/** The "Run on" control (spec decision 5): Auto / NVIDIA cloud / Local Ollama, each disabled with its reason. */

import type { Mode } from '../api/client';
import type { AskProvider, ModelsBody, RunSummary } from '../api/types';
import { copy, staticBanner } from '../copy';
import { allRunsLocal } from './provider';
import { day } from './runs';

export interface RunOnOption {
  value: AskProvider;
  label: string;
  enabled: boolean;
  reason: string | null;
}

const VALUES: readonly AskProvider[] = ['auto', 'nvidia', 'ollama'];

export function runOnOptions(models: ModelsBody, mode: Mode, runs: RunSummary[]): RunOnOption[] {
  if (mode.kind === 'static') {
    const why = staticBanner(day(mode.exportedAt));
    return VALUES.map((value) => ({ value, label: copy.models.choice[value], enabled: false, reason: why }));
  }
  const noKey = models.nvidia_key_present
    ? null
    : allRunsLocal(runs)
      ? `${copy.models.noKey} ${copy.models.allLocal}`
      : copy.models.noKey;
  const ollamaDown = models.ollama_reachable === false ? copy.models.ollamaDown : null;
  const nothing = noKey !== null && ollamaDown !== null;
  return [
    { value: 'auto', label: copy.models.choice.auto, enabled: !nothing, reason: nothing ? ollamaDown : null },
    { value: 'nvidia', label: copy.models.choice.nvidia, enabled: noKey === null, reason: noKey },
    { value: 'ollama', label: copy.models.choice.ollama, enabled: ollamaDown === null, reason: ollamaDown },
  ];
}
