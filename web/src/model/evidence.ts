/** The Evidence view's word filter and its "long excerpt" rule. The filter reads the full text of every excerpt
 * and conversation, so what is folded away on screen is still found. */

import type { Conversation, DatasetBody, Rule } from '../api/types';

/** An excerpt longer than this shows its first lines with "Show full text". */
export const LONG_EXCERPT = 260;
export const isLong = (text: string): boolean => text.length > LONG_EXCERPT;

const has = (needle: string, ...fields: string[]): boolean => fields.some((f) => f.toLowerCase().includes(needle));

export function filterDataset(
  dataset: Pick<DatasetBody, 'excerpts' | 'conversations'>,
  query: string,
): { excerpts: Rule[]; conversations: Conversation[] } {
  const needle = query.trim().toLowerCase();
  if (!needle) return { excerpts: dataset.excerpts, conversations: dataset.conversations };
  return {
    excerpts: dataset.excerpts.filter((x) => has(needle, x.id, x.source_body, x.citation, x.title, x.text)),
    conversations: dataset.conversations.filter((c) => has(needle, c.id, c.scenario, c.question, c.answer)),
  };
}
