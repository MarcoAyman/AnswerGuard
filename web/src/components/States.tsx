/** Loading, error and empty states, one look for every view. No spinner: nothing loops (spec section 4). */

import { copy } from '../copy';
import css from './States.module.css';

export function Loading({ page = false }: { page?: boolean }) {
  return (
    <div className={page ? css.page : css.block} aria-busy="true" role="status">
      <span className={css.word}>{copy.states.loading}</span>
      <span className={css.bars} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

export function ErrorState({ onRetry, page = false }: { onRetry: () => void; page?: boolean }) {
  return (
    <div className={page ? css.page : css.block} role="alert">
      <p className={css.error}>{copy.states.error}</p>
      <button type="button" className="button button--quiet" onClick={onRetry}>
        {copy.states.retry}
      </button>
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className={css.empty}>{text}</p>;
}
