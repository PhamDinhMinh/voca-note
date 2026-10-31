import type { Vocabulary } from '../../domain/vocabulary/types';
import type { QuizVocabularyItem } from '../../domain/quiz/types';

/** Maps stored entries to the storage-agnostic shape the quiz engine expects. */
export function toQuizItems(words: Vocabulary[]): QuizVocabularyItem[] {
  return words.map(({ id, word, meaning, partOfSpeech }) => ({ id, word, meaning, partOfSpeech }));
}
