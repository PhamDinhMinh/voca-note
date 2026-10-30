import type { VocabularyRepository } from '../repositories/VocabularyRepository';
import type { QuizHistoryRepository } from '../repositories/QuizHistoryRepository';
import type {
  NewVocabularyInput,
  Vocabulary,
  VocabularyChanges,
} from '../../domain/vocabulary/types';
import type { QuizResult } from '../../domain/quiz/types';

/** Vocabulary repository that asks for a backup after every successful write. */
export class SyncedVocabularyRepository implements VocabularyRepository {
  constructor(
    private readonly inner: VocabularyRepository,
    private readonly onWrite: () => void,
  ) {}

  list() {
    return this.inner.list();
  }

  getById(id: string) {
    return this.inner.getById(id);
  }

  findByWord(word: string) {
    return this.inner.findByWord(word);
  }

  async add(input: NewVocabularyInput): Promise<Vocabulary> {
    const saved = await this.inner.add(input);
    this.onWrite();
    return saved;
  }

  async update(id: string, changes: VocabularyChanges): Promise<Vocabulary> {
    const saved = await this.inner.update(id, changes);
    this.onWrite();
    return saved;
  }

  async remove(id: string): Promise<void> {
    await this.inner.remove(id);
    this.onWrite();
  }
}

/** Quiz history repository that asks for a backup after saving a result. */
export class SyncedQuizHistoryRepository implements QuizHistoryRepository {
  constructor(
    private readonly inner: QuizHistoryRepository,
    private readonly onWrite: () => void,
  ) {}

  async saveResult(result: QuizResult): Promise<void> {
    await this.inner.saveResult(result);
    this.onWrite();
  }

  listRecent(limit?: number) {
    return this.inner.listRecent(limit);
  }

  getResult(sessionId: string) {
    return this.inner.getResult(sessionId);
  }
}
