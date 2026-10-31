import type { AppServices } from '../app/services';
import type { DictionaryClient, DictionaryLookupResult } from '../data/dictionary/types';
import type { SqlDatabase } from '../data/database/types';
import type { PartOfSpeech } from '../domain/vocabulary/types';
import type { BackupService, BackupStatus, RestoreResult } from '../data/sync/CloudBackup';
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

/** Backup double whose status and restore outcome tests can script. */
export class FakeBackupService implements BackupService {
  status: BackupStatus = {
    lastSyncedAt: null,
    pendingChanges: 1,
    recoveryCode: '7K3M-QX9T-2B8R-VN4D',
    recoveryCodeSaved: false,
    transferred: false,
  };
  restoreResult: RestoreResult = { status: 'restored', words: 2, sessions: 1 };
  syncError: Error | null = null;
  readonly restored: string[] = [];
  readonly listeners = new Set<() => void>();

  async getStatus(): Promise<BackupStatus> {
    return { ...this.status };
  }

  async syncNow(): Promise<void> {
    if (this.syncError) {
      throw this.syncError;
    }
    this.status.lastSyncedAt = '2026-10-31T08:00:00.000Z';
    this.status.pendingChanges = 0;
  }

  async restore(code: string): Promise<RestoreResult> {
    this.restored.push(code);
    return this.restoreResult;
  }

  async markRecoveryCodeSaved(): Promise<void> {
    this.status.recoveryCodeSaved = true;
  }

  async regenerateRecoveryCode(): Promise<void> {
    this.status.recoveryCode = 'NEWC-0DE0-0000-0001';
    this.status.recoveryCodeSaved = false;
  }

  async startNewBackup(): Promise<void> {
    this.status.transferred = false;
    this.status.recoveryCode = 'FRSH-C0DE-0000-0002';
    this.status.recoveryCodeSaved = false;
  }

  onDataChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export interface TestServices extends AppServices {
  db: SqlDatabase;
  dictionary: FakeDictionary;
  vocabulary: SqliteVocabularyRepository;
  quizHistory: SqliteQuizHistoryRepository;
}

export async function createTestServices(
  seed: Array<[word: string, meaning: string, partOfSpeech?: PartOfSpeech | null]> = [],
): Promise<TestServices> {
  const db = await createMigratedTestDatabase();
  const vocabulary = new SqliteVocabularyRepository(db);
  for (const [word, meaning, partOfSpeech] of seed) {
    await vocabulary.add({ word, meaning, partOfSpeech, verificationStatus: 'unverified' });
  }
  return {
    db,
    vocabulary,
    quizHistory: new SqliteQuizHistoryRepository(db),
    dictionary: new FakeDictionary(),
    backup: null,
  };
}
