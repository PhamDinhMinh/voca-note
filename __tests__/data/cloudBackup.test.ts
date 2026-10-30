import { CloudBackup } from '../../src/data/sync/CloudBackup';
import { SqliteQuizHistoryRepository } from '../../src/data/repositories/QuizHistoryRepository';
import { SqliteVocabularyRepository } from '../../src/data/repositories/VocabularyRepository';
import { AuthClient, AuthSessionManager } from '../../src/data/sync/supabaseAuth';
import { SyncEngine } from '../../src/data/sync/SyncEngine';
import { SyncMetaStore } from '../../src/data/sync/syncMetaStore';
import { SyncScheduler } from '../../src/data/sync/SyncScheduler';
import type {
  RecoveryApi,
  RedeemResult,
  RemoteQuizSession,
  RemoteSnapshot,
  RemoteWord,
  SyncApi,
} from '../../src/data/sync/types';
import type { SqlDatabase } from '../../src/data/database/types';
import { normalizeRecoveryCode } from '../../src/domain/backup/recoveryCode';
import { createMigratedTestDatabase } from '../../src/test-utils/sqliteTestDatabase';

interface Account {
  words: Map<string, RemoteWord>;
  sessions: Map<string, RemoteQuizSession>;
}

/** Multi-account stand-in for Supabase: auth, RLS-scoped sync and recovery codes. */
class FakeCloud {
  accounts = new Map<string, Account>();
  /** normalized code → owner */
  codes = new Map<string, string>();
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
      refresh: async token => ({ accessToken: token, refreshToken: token, expiresAt: 4_000_000_000, userId: token }),
    };
  }

  /** API acting as whoever `currentUser` resolves to, like a JWT would. */
  api(currentUser: () => Promise<string>): SyncApi & RecoveryApi {
    const mine = async () => this.account(await currentUser());
    return {
      pushWords: async (words: RemoteWord[]) => {
        const account = await mine();
        words.forEach(w => account.words.set(w.id, { ...w }));
      },
      deleteWords: async (ids: string[]) => {
        const account = await mine();
        ids.forEach(id => account.words.delete(id));
      },
      pushQuizSessions: async (sessions: RemoteQuizSession[]) => {
        const account = await mine();
        sessions.forEach(s => account.sessions.set(s.id, structuredClone(s)));
      },
      pull: async (): Promise<RemoteSnapshot> => {
        const account = await mine();
        return {
          words: [...account.words.values()].map(w => ({ ...w })),
          sessions: [...account.sessions.values()].map(s => structuredClone(s)),
        };
      },
      createRecoveryCode: async () => {
        const userId = await currentUser();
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
        const userId = await currentUser();
        const owner = this.codes.get(normalizeRecoveryCode(code));
        if (!owner) {
          return { status: 'invalid_code' };
        }
        const from = this.account(owner);
        const to = this.account(userId);
        let words = 0;
        let sessions = 0;
        if (owner !== userId) {
          from.words.forEach((w, id) => to.words.has(id) || (to.words.set(id, w), words++));
          from.sessions.forEach((s, id) => to.sessions.has(id) || (to.sessions.set(id, s), sessions++));
          this.accounts.delete(owner);
          for (const [c, o] of this.codes) {
            if (o === userId) {
              this.codes.delete(c);
            }
          }
          this.codes.set(normalizeRecoveryCode(code), userId);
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
}

async function install(cloud: FakeCloud): Promise<Install> {
  const db = await createMigratedTestDatabase();
  const meta = new SyncMetaStore(db);
  const sessions = new AuthSessionManager(meta, cloud.auth());
  const api = cloud.api(async () => (await sessions.getSession()).userId);
  const backup = new CloudBackup(new SyncEngine(db, api), sessions, api, meta);
  backup.attach(new SyncScheduler(backup));
  return {
    db,
    backup,
    sessions,
    words: new SqliteVocabularyRepository(db),
    history: new SqliteQuizHistoryRepository(db),
  };
}

describe('CloudBackup', () => {
  let cloud: FakeCloud;
  const opened: Install[] = [];

  async function open() {
    const app = await install(cloud);
    opened.push(app);
    return app;
  }

  beforeEach(() => {
    cloud = new FakeCloud();
  });

  afterEach(() => {
    opened.splice(0).forEach(app => app.db.close());
  });

  it('signs in anonymously, backs up and issues a recovery code', async () => {
    const app = await open();
    expect(await app.backup.getStatus()).toEqual({
      lastSyncedAt: null,
      recoveryCode: null,
      recoveryCodeSaved: false,
    });
    await app.words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    await app.backup.syncNow();

    const status = await app.backup.getStatus();
    expect(status.recoveryCode).toBe('0001-AAAA-BBBB-CCCC');
    expect(status.recoveryCodeSaved).toBe(false);
    expect(status.lastSyncedAt).not.toBeNull();
    expect([...cloud.account('user-1').words.values()].map(w => w.word)).toEqual(['house']);

    await app.backup.markRecoveryCodeSaved();
    expect((await app.backup.getStatus()).recoveryCodeSaved).toBe(true);
  });

  it('restores a notebook into a reinstalled app with the recovery code', async () => {
    const first = await open();
    const house = await first.words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    await first.history.saveResult({
      sessionId: 'session-1',
      mode: 'en_to_vi',
      questionCount: 1,
      correctCount: 1,
      totalScore: 900,
      startedAt: '2026-10-30T10:00:00.000Z',
      completedAt: '2026-10-30T10:00:10.000Z',
      answers: [
        {
          questionId: 'q',
          wordId: house.id,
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
    });
    await first.backup.syncNow();
    const code = (await first.backup.getStatus()).recoveryCode!;

    // Reinstall: a new database and a new anonymous account.
    const second = await open();
    await second.words.add({ word: 'river', meaning: 'dòng sông', verificationStatus: 'unverified' });
    await second.backup.syncNow();
    expect((await second.sessions.getSession()).userId).toBe('user-2');

    expect(await second.backup.restore(code.toLowerCase().replace(/-/g, ' '))).toEqual({
      status: 'restored',
      words: 1,
      sessions: 1,
    });
    expect((await second.words.list()).map(w => w.word).sort()).toEqual(['house', 'river']);
    expect(await second.history.getResult('session-1')).toMatchObject({ totalScore: 900 });

    // The code now belongs to the new install and keeps working for the next one.
    expect(await second.backup.getStatus()).toMatchObject({
      recoveryCode: code,
      recoveryCodeSaved: true,
    });
    expect(cloud.codes.get(normalizeRecoveryCode(code))).toBe('user-2');
    expect([...cloud.account('user-2').words.values()].map(w => w.word).sort()).toEqual([
      'house',
      'river',
    ]);
  });

  it('rejects malformed and unknown codes', async () => {
    const app = await open();
    await expect(app.backup.restore('not a code')).resolves.toEqual({ status: 'invalid_code' });
    await expect(app.backup.restore('ZZZZ-ZZZZ-ZZZZ-ZZZZ')).resolves.toEqual({
      status: 'invalid_code',
    });
    expect(await app.words.list()).toEqual([]);
  });

  it('re-uploads everything and issues a new code when the account changes', async () => {
    const app = await open();
    await app.words.add({ word: 'house', meaning: 'ngôi nhà', verificationStatus: 'unverified' });
    await app.backup.syncNow();
    const oldCode = (await app.backup.getStatus()).recoveryCode;

    // The stored session is replaced by another account (e.g. a rejected refresh token).
    const meta = new SyncMetaStore(app.db);
    await meta.setJson('auth_session', {
      accessToken: 'user-9',
      refreshToken: 'user-9',
      expiresAt: 4_000_000_000,
      userId: 'user-9',
    });
    const sessions = new AuthSessionManager(meta, cloud.auth());
    const api = cloud.api(async () => (await sessions.getSession()).userId);
    const backup = new CloudBackup(new SyncEngine(app.db, api), sessions, api, meta);
    await backup.syncNow();

    expect([...cloud.account('user-9').words.values()].map(w => w.word)).toEqual(['house']);
    const status = await backup.getStatus();
    expect(status.recoveryCode).not.toBe(oldCode);
    expect(status.recoveryCodeSaved).toBe(false);
  });
});
