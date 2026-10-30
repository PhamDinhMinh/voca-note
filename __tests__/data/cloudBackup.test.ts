import { CloudBackup } from '../../src/data/sync/CloudBackup';
import { SqliteQuizHistoryRepository } from '../../src/data/repositories/QuizHistoryRepository';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { AuthClient, AuthSessionManager } from '../../src/data/sync/supabaseAuth';
import { SyncEngine } from '../../src/data/sync/SyncEngine';
import { SyncMetaStore } from '../../src/data/sync/syncMetaStore';
import { SyncScheduler } from '../../src/data/sync/SyncScheduler';
import {
  AccountTransferredError,
  RecoveryApi,
  RedeemResult,
  RemoteQuizSession,
  RemoteSnapshot,
  RemoteWord,
  SyncApi,
  SyncRequestError,
} from '../../src/data/sync/types';
import type { SqlDatabase } from '../../src/data/database/types';
import type { QuizResult } from '../../src/domain/quiz/types';
import { normalizeRecoveryCode } from '../../src/domain/backup/recoveryCode';
import { MemorySecureStore } from '../../src/test-utils/memorySecureStore';
import { createMigratedTestDatabase } from '../../src/test-utils/sqliteTestDatabase';

interface Account {
  words: Map<string, RemoteWord>;
  sessions: Map<string, RemoteQuizSession>;
}

/**
 * Multi-account stand-in for Supabase: anonymous auth, RLS-scoped sync,
 * recovery codes and retired accounts, mirroring the SQL functions.
 */
class FakeCloud {
  accounts = new Map<string, Account>();
  /** normalized code → owner */
  codes = new Map<string, string>();
  transferred = new Set<string>();
  offline = false;
  private users = 0;
  private codeSeq = 0;

  account(userId: string): Account {
    let account = this.accounts.get(userId);
    if (!account) {
      account = { words: new Map(), sessions: new Map() };
      this.accounts.set(userId, account);
    }
    return account;
  }

  auth(): AuthClient {
    return {
      signInAnonymously: async () => {
        const userId = `user-${++this.users}`;
        this.account(userId);
        return { accessToken: userId, refreshToken: userId, expiresAt: 4_000_000_000, userId };
      },
      refresh: async token => ({
        accessToken: token,
        refreshToken: token,
        expiresAt: 4_000_000_000,
        userId: token,
      }),
    };
  }

  /** API acting as whoever `currentUser` resolves to, like a JWT would. */
  api(currentUser: () => Promise<string>): SyncApi & RecoveryApi {
    const caller = async () => {
      if (this.offline) {
        throw new SyncRequestError('offline');
      }
      const userId = await currentUser();
      if (this.transferred.has(userId)) {
        throw new AccountTransferredError();
      }
      return userId;
    };
    const mine = async () => this.account(await caller());
    return {
      pushWords: async (words: RemoteWord[]) => {
        const account = await mine();
        for (const w of words) {
          const current = account.words.get(w.id);
          if (!current || current.updated_at <= w.updated_at) {
            account.words.set(w.id, { ...w });
          }
        }
      },
      deleteWords: async (ids: string[]) => {
        const account = await mine();
        ids.forEach(id => account.words.delete(id));
      },
      pushQuizSessions: async (sessions: RemoteQuizSession[]) => {
        const account = await mine();
        sessions.forEach(s => account.sessions.has(s.id) || account.sessions.set(s.id, structuredClone(s)));
      },
      pull: async (): Promise<RemoteSnapshot> => {
        const account = await mine();
        return {
          words: [...account.words.values()].map(w => ({ ...w })),
          sessions: [...account.sessions.values()].map(s => structuredClone(s)),
        };
      },
      createRecoveryCode: async () => {
        const userId = await caller();
        for (const [code, owner] of this.codes) {
          if (owner === userId) {
            this.codes.delete(code);
          }
        }
        const code = `${String(++this.codeSeq).padStart(4, '0')}-AAAA-BBBB-CCCC`;
        this.codes.set(normalizeRecoveryCode(code), userId);
        return code;
      },
      redeemRecoveryCode: async (code: string): Promise<RedeemResult> => {
        const userId = await caller();
        const owner = this.codes.get(normalizeRecoveryCode(code));
        if (!owner) {
          return { status: 'invalid_code' };
        }
        let words = 0;
        let sessions = 0;
        if (owner !== userId) {
          const from = this.account(owner);
          const to = this.account(userId);
          from.words.forEach((w, id) => {
            const existing = to.words.get(id);
            if (!existing || existing.updated_at < w.updated_at) {
              to.words.set(id, w);
              words++;
            }
          });
          from.sessions.forEach((s, id) => to.sessions.has(id) || (to.sessions.set(id, s), sessions++));
          this.accounts.set(owner, { words: new Map(), sessions: new Map() });
          for (const [c, o] of this.codes) {
            if (o === userId) {
              this.codes.delete(c);
            }
          }
          this.codes.set(normalizeRecoveryCode(code), userId);
          this.transferred.add(owner);
        }
        return { status: 'restored', words, sessions };
      },
    };
  }
}

interface Install {
  db: SqlDatabase;
  backup: CloudBackup;
  words: SqliteVocabularyRepository;
  history: SqliteQuizHistoryRepository;
  sessions: AuthSessionManager;
  secure: MemorySecureStore;
}

function quiz(sessionId: string, wordId: string): QuizResult {
  return {
    sessionId,
    mode: 'en_to_vi',
    questionCount: 1,
    correctCount: 1,
    totalScore: 900,
    startedAt: '2026-10-30T10:00:00.000Z',
    completedAt: '2026-10-30T10:00:10.000Z',
    answers: [
      {
        questionId: 'q',
        wordId,
        questionType: 'en_to_vi',
        prompt: 'house',
        selectedIndex: 0,
        selectedAnswer: 'ngôi nhà',
        correctAnswer: 'ngôi nhà',
        outcome: 'correct',
        responseTimeMs: 3000,
        points: 900,
        answeredAt: '2026-10-30T10:00:03.000Z',
      },
    ],
  };
}

describe('CloudBackup', () => {
  let cloud: FakeCloud;
  const opened: SqlDatabase[] = [];

  /** An install; pass `secure` to simulate an iOS reinstall that kept its Keychain. */
  async function install(secure = new MemorySecureStore()): Promise<Install> {
    const db = await createMigratedTestDatabase();
    opened.push(db);
    const meta = new SyncMetaStore(db);
    const sessions = new AuthSessionManager(secure, cloud.auth());
    const api = cloud.api(async () => (await sessions.getSession()).userId);
    const backup = new CloudBackup(new SyncEngine(db, api), sessions, api, meta, secure);
    backup.attach(new SyncScheduler(backup));
    return {
      db,
      backup,
      sessions,
      secure,
      words: new SqliteVocabularyRepository(db),
      history: new SqliteQuizHistoryRepository(db),
    };
  }

  const add = (app: Install, word: string, meaning: string) =>
    app.words.add({ word, meaning, verificationStatus: 'unverified' });
  const serverWords = (userId: string) =>
    [...cloud.account(userId).words.values()].map(w => w.word).sort();

  beforeEach(() => {
    cloud = new FakeCloud();
  });

  afterEach(() => {
    opened.splice(0).forEach(db => db.close());
  });

  it('signs in anonymously, backs up and keeps credentials out of SQLite', async () => {
    const app = await install();
    expect(await app.backup.getStatus()).toEqual({
      lastSyncedAt: null,
      pendingChanges: 0,
      recoveryCode: null,
      recoveryCodeSaved: false,
      transferred: false,
    });
    await add(app, 'house', 'ngôi nhà');
    expect((await app.backup.getStatus()).pendingChanges).toBe(1);

    await app.backup.syncNow();
    const status = await app.backup.getStatus();
    expect(status).toMatchObject({
      pendingChanges: 0,
      recoveryCode: '0001-AAAA-BBBB-CCCC',
      recoveryCodeSaved: false,
    });
    expect(status.lastSyncedAt).not.toBeNull();
    expect(serverWords('user-1')).toEqual(['house']);

    const { rows } = await app.db.execute('SELECT key, value FROM sync_meta');
    const stored = JSON.stringify(rows);
    expect(stored).not.toMatch(/user-1-token|AAAA-BBBB|refresh/);
    expect([...app.secure.values.keys()].sort()).toEqual(['auth_session', 'recovery_code']);

    await app.backup.markRecoveryCodeSaved();
    expect((await app.backup.getStatus()).recoveryCodeSaved).toBe(true);
  });

  it('keeps working offline and only reports a backup once the server confirms it', async () => {
    const app = await install();
    await add(app, 'house', 'ngôi nhà');
    await app.backup.syncNow();
    const confirmedAt = (await app.backup.getStatus()).lastSyncedAt;

    cloud.offline = true;
    const river = await add(app, 'river', 'dòng sông');
    await app.words.update(river.id, { meaning: 'con sông' });
    await app.history.saveResult(quiz('session-1', river.id));
    await expect(app.backup.syncNow()).rejects.toThrow('offline');
    expect(await app.backup.getStatus()).toMatchObject({
      lastSyncedAt: confirmedAt,
      pendingChanges: 2,
    });

    cloud.offline = false;
    await app.backup.syncNow();
    expect((await app.backup.getStatus()).pendingChanges).toBe(0);
    expect(serverWords('user-1')).toEqual(['house', 'river']);
    expect(cloud.account('user-1').sessions.has('session-1')).toBe(true);
  });

  it('does not bring back a word deleted while offline', async () => {
    const app = await install();
    const house = await add(app, 'house', 'ngôi nhà');
    await app.backup.syncNow();
    cloud.offline = true;
    await app.words.remove(house.id);
    await expect(app.backup.syncNow()).rejects.toThrow();
    cloud.offline = false;
    await app.backup.syncNow();
    expect(await app.words.list()).toEqual([]);
    expect(serverWords('user-1')).toEqual([]);
  });

  it('restores into a reinstalled app with the recovery code and keeps its own words', async () => {
    const first = await install();
    const house = await add(first, 'house', 'ngôi nhà');
    await first.history.saveResult(quiz('session-1', house.id));
    await first.backup.syncNow();
    const code = (await first.backup.getStatus()).recoveryCode!;

    const second = await install();
    await add(second, 'river', 'dòng sông');
    await second.backup.syncNow();

    expect(await second.backup.restore(code.toLowerCase().replace(/-/g, ' '))).toEqual({
      status: 'restored',
      words: 1,
      sessions: 1,
    });
    expect((await second.words.list()).map(w => w.word).sort()).toEqual(['house', 'river']);
    expect(await second.history.getResult('session-1')).toMatchObject({ totalScore: 900 });
    expect(await second.backup.getStatus()).toMatchObject({
      recoveryCode: code,
      recoveryCodeSaved: true,
      pendingChanges: 0,
    });
    expect(serverWords('user-2')).toEqual(['house', 'river']);
  });

  it('pauses the old install after its code is used elsewhere, without re-uploading', async () => {
    const first = await install();
    await add(first, 'house', 'ngôi nhà');
    await first.backup.syncNow();
    const code = (await first.backup.getStatus()).recoveryCode!;
    const second = await install();
    await second.backup.restore(code);

    const changed = jest.fn();
    first.backup.onDataChanged(changed);
    await add(first, 'apple', 'quả táo');
    await first.backup.syncNow();

    expect(changed).toHaveBeenCalled();
    expect(await first.backup.getStatus()).toMatchObject({ transferred: true, recoveryCode: '0001-AAAA-BBBB-CCCC' });
    expect(serverWords('user-1')).toEqual([]);
    expect(serverWords('user-2')).toEqual(['house']);
    // Local words are untouched, and later syncs stay quiet.
    expect((await first.words.list()).map(w => w.word).sort()).toEqual(['apple', 'house']);
    await first.backup.syncNow();
    expect(serverWords('user-1')).toEqual([]);

    // Explicitly starting over makes a separate backup with a new code.
    await first.backup.startNewBackup();
    const fresh = await first.backup.getStatus();
    expect(fresh.transferred).toBe(false);
    expect(fresh.recoveryCode).not.toBe(code);
    expect(serverWords('user-3')).toEqual(['apple', 'house']);
    expect(serverWords('user-2')).toEqual(['house']);
  });

  it('lets the paused install take the backup back with the code', async () => {
    const first = await install();
    await add(first, 'house', 'ngôi nhà');
    await first.backup.syncNow();
    const code = (await first.backup.getStatus()).recoveryCode!;
    const second = await install();
    await add(second, 'river', 'dòng sông');
    await second.backup.restore(code);
    await first.backup.syncNow();

    expect(await first.backup.restore(code)).toMatchObject({ status: 'restored' });
    expect((await first.words.list()).map(w => w.word).sort()).toEqual(['house', 'river']);
    expect((await first.backup.getStatus()).transferred).toBe(false);
    await second.backup.syncNow();
    expect((await second.backup.getStatus()).transferred).toBe(true);
  });

  it('replaces a leaked code', async () => {
    const app = await install();
    await app.backup.syncNow();
    const old = (await app.backup.getStatus()).recoveryCode!;
    await app.backup.markRecoveryCodeSaved();
    await app.backup.regenerateRecoveryCode();

    const status = await app.backup.getStatus();
    expect(status.recoveryCode).not.toBe(old);
    expect(status.recoveryCodeSaved).toBe(false);
    const other = await install();
    expect(await other.backup.restore(old)).toEqual({ status: 'invalid_code' });
  });

  it('restores on its own when a reinstall still has its Keychain session (iOS)', async () => {
    const first = await install();
    await add(first, 'house', 'ngôi nhà');
    await first.backup.syncNow();
    const code = (await first.backup.getStatus()).recoveryCode;

    const reinstalled = await install(first.secure);
    await reinstalled.backup.syncNow();
    expect((await reinstalled.words.list()).map(w => w.word)).toEqual(['house']);
    expect((await reinstalled.backup.getStatus()).recoveryCode).toBe(code);
  });

  it('rejects malformed and unknown codes', async () => {
    const app = await install();
    await expect(app.backup.restore('not a code')).resolves.toEqual({ status: 'invalid_code' });
    await expect(app.backup.restore('ZZZZ-ZZZZ-ZZZZ-ZZZZ')).resolves.toEqual({
      status: 'invalid_code',
    });
    expect(await app.words.list()).toEqual([]);
  });

  it('re-uploads everything and issues a new code when the session is replaced', async () => {
    const app = await install();
    await add(app, 'house', 'ngôi nhà');
    await app.backup.syncNow();
    const oldCode = (await app.backup.getStatus()).recoveryCode;

    // e.g. the refresh token was rejected and a new anonymous account began.
    await app.sessions.signOut();
    await app.backup.syncNow();

    expect(serverWords('user-2')).toEqual(['house']);
    const status = await app.backup.getStatus();
    expect(status.recoveryCode).not.toBe(oldCode);
    expect(status.recoveryCodeSaved).toBe(false);
  });
});
