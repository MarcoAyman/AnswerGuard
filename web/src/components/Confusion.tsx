/** A two-by-two count of where two verdicts agree and where they do not, each cell named in plain words. */

import type { ConfusionCell } from '../model/scorecard';
import css from './Confusion.module.css';

export function Confusion({ cells, caption }: { cells: ConfusionCell[]; caption: string }) {
  return (
    <figure className={css.figure}>
      <ul className={css.grid}>
        {cells.map((cell) => (
          <li key={cell.label} className={css.cell} data-agrees={cell.agrees}>
            <span className={css.count}>{cell.count}</span>
            <span className={css.label}>{cell.label}</span>
          </li>
        ))}
      </ul>
      <figcaption className={css.caption}>{caption}</figcaption>
    </figure>
  );
}
