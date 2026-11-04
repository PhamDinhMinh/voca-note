import type { VocabularyRepository } from '../repositories/VocabularyRepository';
import type { QuizHistoryRepository } from '../repositories/QuizHistoryRepository';
import type {
  BulkSaveOptions,
  NewMeaningsInput,
  NewVocabularyInput,
  PartOfSpeech,
  SaveOptions,
  SavedMeanings,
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

  findSenses(word: string) {
    return this.inner.findSenses(word);
  }

  async add(input: NewVocabularyInput, options?: SaveOptions): Promise<Vocabulary> {
    const saved = await this.inner.add(input, options);
    this.onWrite();
    return saved;
  }

  checkMeanings(word: string, meanings: Array<{ meaning: string; partOfSpeech: PartOfSpeech | null }>) {
    return this.inner.checkMeanings(word, meanings);
  }

  async addMeanings(input: NewMeaningsInput): Promise<SavedMeanings> {
    const saved = await this.inner.addMeanings(input);
    this.onWrite();
    return saved;
  }

  async addEntries(groups: NewMeaningsInput[], options?: BulkSaveOptions): Promise<SavedMeanings> {
    const saved = await this.inner.addEntries(groups, options);
    // One backup request for the whole batch.
    this.onWrite();
    return saved;
  }

  async update(id: string, changes: VocabularyChanges, options?: SaveOptions): Promise<Vocabulary> {
    const saved = await this.inner.update(id, changes, options);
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

  listMissedWordIds() {
    return this.inner.listMissedWordIds();
  }
}
