/** An id, hash or model name in Plex Mono, with an optional copy button. */

import { CopyButton } from './CopyButton';
import css from './Mono.module.css';

export function Mono({ children, copyable = false, label }: { children: string; copyable?: boolean; label?: string }) {
  if (!copyable) return <code className={css.mono}>{children}</code>;
  return (
    <span className={css.wrap}>
      <code className={css.mono}>{children}</code>
      <CopyButton text={children} label={label} />
    </span>
  );
}
