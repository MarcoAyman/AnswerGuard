/** Every answer of a run with more than one: verdict, id, question and the one-sentence reason. */

import { copy } from '../copy';
import type { ResultCard } from '../model/cards';
import { href } from '../model/route';
import css from './ItemList.module.css';
import { VerdictStamp } from './VerdictStamp';

export function ItemList({ cards, selectedId }: { cards: ResultCard[]; selectedId: string | null }) {
  return (
    <nav aria-label={copy.live.itemsTitle}>
      <ul className={css.list}>
        {cards.map((card) => (
          <li key={card.itemId}>
            <a
              className={css.row}
              data-testid="item-row"
              href={href({ view: 'live', runId: card.runId, itemId: card.itemId })}
              aria-current={card.itemId === selectedId ? 'true' : undefined}
            >
              <span className={css.stamp}>
                <VerdictStamp verdict={card.verdict} size="sm" land={false} />
              </span>
              <code className={css.id}>{card.itemId}</code>
              <span className={css.text}>
                <span className={css.question}>{card.question}</span>
                <span className={css.headline}>{card.headline}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
