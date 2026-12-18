/** What Cohen's kappa means, one tap or focus away from every place it is shown. */

import { useId, useState } from 'react';
import { copy } from '../copy';
import css from './KappaHelp.module.css';

export function KappaHelp() {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className={css.wrap} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        className={css.button}
        data-testid="kappa-help"
        aria-label={copy.scorecard.kappaLabel}
        aria-describedby={id}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      >
        ?
      </button>
      <span role="tooltip" id={id} className={css.tip} hidden={!open}>
        {copy.gloss.kappa}
      </span>
    </span>
  );
}
