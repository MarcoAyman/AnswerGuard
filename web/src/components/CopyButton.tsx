/** Copies exact text to the clipboard and says so for a moment. */

import { useEffect, useState } from 'react';
import { copy } from '../copy';
import { Glyph } from './Glyph';
import css from './Mono.module.css';

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className={css.copy}
      aria-label={label ? `${copy.card.copy}: ${label}` : copy.card.copy}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => setCopied(true));
      }}
    >
      <Glyph name={copied ? 'check' : 'copy'} size={14} />
      <span aria-live="polite">{copied ? copy.card.copied : copy.card.copy}</span>
    </button>
  );
}
