import type { QuizHistoryRepository } from '../../data/repositories/QuizHistoryRepository';
import type { VocabularyRepository } from '../../data/repositories/VocabularyRepository';
import type { QuizVocabularyItem } from '../../domain/quiz/types';
import { toQuizItems } from './quizVocabulary';

/** Which words a round asks about. */
export type QuizSource =
  | { kind: 'all' }
  /** Words whose most recent answer was wrong or ran out of time. */
  | { kind: 'missed' }
  /** Words the player picked. */
  | { kind: 'chosen'; wordIds: string[] };

export const ALL_WORDS: QuizSource = { kind: 'all' };

export interface QuizPool {
  /** Every saved entry: wrong answers come from these. */
  items: QuizVocabularyItem[];
  /** Entries to ask about, all of them saved; unset for the whole library. */
  targetIds?: string[];
}

/** Keeps the saved ids among `ids`, each once, in order. */
export function savedIds(ids: readonly string[], items: QuizVocabularyItem[]): string[] {
  const present = new Set(items.map(i => i.id));
  return [...new Set(ids)].filter(id => present.has(id));
}

/** Loads what a round of `source` is built from. */
export async function loadQuizPool(
  source: QuizSource,
  vocabulary: Pick<VocabularyRepository, 'list'>,
  quizHistory: Pick<QuizHistoryRepository, 'listMissedWordIds'>,
): Promise<QuizPool> {
  const items = toQuizItems(await vocabulary.list());
  switch (source.kind) {
    case 'all':
      return { items };
    case 'missed':
      return { items, targetIds: savedIds(await quizHistory.listMissedWordIds(), items) };
    case 'chosen':
      return { items, targetIds: savedIds(source.wordIds, items) };
  }
}
