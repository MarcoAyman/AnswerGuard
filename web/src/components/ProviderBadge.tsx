/** Where a run ran, read from its manifests. The only component that maps a provider to a colour, and always
 * with a glyph and words beside it (spec section 4, Providers). */

import type { ProviderBadge as Badge } from '../model/provider';
import { Glyph } from './Glyph';
import css from './ProviderBadge.module.css';

export function ProviderBadge({
  badge,
  model,
  testId = 'run-badge',
}: {
  badge: Badge;
  model?: string | null;
  testId?: 'run-badge' | 'next-run-badge';
}) {
  return (
    <span className={css.badge} data-testid={testId} data-provider-kind={badge.kind}>
      {badge.glyph && <Glyph name={badge.glyph} size={14} />}
      <span>{badge.label}</span>
      {model && <code className={css.model}>{model}</code>}
    </span>
  );
}
