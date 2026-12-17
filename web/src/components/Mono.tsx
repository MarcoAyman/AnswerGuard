/** An id, hash or model name in Plex Mono, with an optional copy button. */

import { useEffect, useState } from 'react';
import { copy } from '../copy';
import { Glyph } from './Glyph';
import css from './Mono.module.css';

export function Mono({ children, copyable = false, label }: { children: string; copyable?: boolean; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  if (!copyable) return <code className={css.mono}>{children}</code>;
  return (
    <span className={css.wrap}>
      <code className={css.mono}>{children}</code>
      <button
        type="button"
        className={css.copy}
        aria-label={label ? `${copy.card.copy}: ${label}` : copy.card.copy}
        onClick={() => {
          void navigator.clipboard.writeText(children).then(() => setCopied(true));
        }}
      >
        <Glyph name={copied ? 'check' : 'copy'} size={14} />
        <span aria-live="polite">{copied ? copy.card.copied : copy.card.copy}</span>
      </button>
    </span>
  );
}
