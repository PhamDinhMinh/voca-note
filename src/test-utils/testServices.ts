import type { AppServices } from '../app/services';
import type { DictionaryClient, DictionaryLookupResult } from '../data/dictionary/types';
import type { SqlDatabase } from '../data/database/types';
import { SqliteVocabularyRepository } from '../data/repositories/VocabularyRepository';
import { SqliteQuizHistoryRepository } from '../data/repositories/QuizHistoryRepository';
import { createMigratedTestDatabase } from './sqliteTestDatabase';

/** Dictionary double whose answers tests can script per word. */
export class FakeDictionary implements DictionaryClient {
  readonly calls: string[] = [];
  private readonly answers = new Map<string, DictionaryLookupResult>();
  fallback: DictionaryLookupResult = { status: 'error', reason: 'network' };

  answer(word: string, result: DictionaryLookupResult): this {
    this.answers.set(word.toLowerCase(), result);
    return this;
  }

  async lookup(word: string): Promise<DictionaryLookupResult> {
    this.calls.push(word);
    return this.answers.get(word.toLowerCase()) ?? this.fallback;
  }
}

export interface TestServices extends AppServices {
  db: SqlDatabase;
  dictionary: FakeDictionary;
  vocabulary: SqliteVocabularyRepository;
  quizHistory: SqliteQuizHistoryRepository;
}

export async function createTestServices(
  seed: Array<[word: string, meaning: string]> = [],
): Promise<TestServices> {
  const db = await createMigratedTestDatabase();
  const vocabulary = new SqliteVocabularyRepository(db);
  for (const [word, meaning] of seed) {
    await vocabulary.add({ word, meaning, verificationStatus: 'unverified' });
  }
  return {
    db,
    vocabulary,
    quizHistory: new SqliteQuizHistoryRepository(db),
    dictionary: new FakeDictionary(),
  };
}
