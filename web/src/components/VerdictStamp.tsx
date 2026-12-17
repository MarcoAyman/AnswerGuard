/** The hallmark: the one loud element of the console. A glyph and the word, never colour alone. */

import { copy } from '../copy';
import { Glyph } from './Glyph';
import css from './VerdictStamp.module.css';

export function VerdictStamp({ verdict, size, land }: { verdict: 'delivered' | 'blocked'; size: 'sm' | 'lg'; land: boolean }) {
  return (
    <span
      className={css.stamp}
      data-testid="verdict-stamp"
      data-verdict={verdict}
      data-size={size}
      data-land={land ? 'true' : undefined}
    >
      <Glyph name={verdict === 'delivered' ? 'check' : 'stop'} size={size === 'lg' ? 22 : 14} />
      <span>{verdict === 'delivered' ? copy.verdict.delivered : copy.verdict.blocked}</span>
    </span>
  );
}
