import type { AuthSessionManager } from './supabaseAuth';
import type { SyncEngine, SyncReport } from './SyncEngine';
import type { SyncMetaStore } from './syncMetaStore';
import type { SyncScheduler } from './SyncScheduler';
import { getSecureJson, SecureStore, setSecureJson } from './secureStore';
import { AccountTransferredError, RecoveryApi } from './types';
import { formatRecoveryCode, isWellFormedRecoveryCode } from '../../domain/backup/recoveryCode';

export interface BackupStatus {
  /** When the server last confirmed a backup; null if it never has. */
  lastSyncedAt: string | null;
  /** Local changes the server has not confirmed yet. */
  pendingChanges: number;
  /** Shown as XXXX-XXXX-XXXX-XXXX; null until the first backup reaches the server. */
  recoveryCode: string | null;
  recoveryCodeSaved: boolean;
  /** The recovery code was used on another install; backup is paused here. */
  transferred: boolean;
}

export type RestoreResult =
  | { status: 'restored'; words: number; sessions: number }
  | { status: 'invalid_code' }
  | { status: 'rate_limited' };

/** What screens can do with the cloud backup. */
export interface BackupService {
  getStatus(): Promise<BackupStatus>;
  /** Backs up and pulls now; rejects if the server cannot be reached. */
  syncNow(): Promise<void>;
  /** Brings the backup behind `code` into this install, merging with local data. */
  restore(code: string): Promise<RestoreResult>;
  markRecoveryCodeSaved(): Promise<void>;
  /** Replaces the recovery code; the old one stops working. */
  regenerateRecoveryCode(): Promise<void>;
  /** After a transfer: back up this install's words as a new, separate backup. */
  startNewBackup(): Promise<void>;
  /** Called when words or quizzes arrive from the server. Returns an unsubscribe. */
  onDataChanged(listener: () => void): () => void;
}

/** The recovery code and the account it belongs to, kept in the secure store. */
interface StoredRecoveryCode {
  userId: string;
  code: string;
  saved: boolean;
}

/**
 * Supabase-backed BackupService. Each install signs in anonymously; the
 * session, not anything about the device, is what the server trusts.
 */
export class CloudBackup implements BackupService {
  private scheduler: SyncScheduler | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly engine: SyncEngine,
    private readonly sessions: AuthSessionManager,
    private readonly recovery: RecoveryApi,
    private readonly meta: SyncMetaStore,
    private readonly secure: SecureStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Lets syncNow and restore take turns with background runs. */
  attach(scheduler: SyncScheduler): void {
    this.scheduler = scheduler;
  }

  /** Background job: upload local changes. */
  async push(): Promise<void> {
    await this.whileActive(async () => {
      await this.prepare();
      await this.engine.push();
      await this.confirmed();
    });
  }

  /** Background job: upload, then merge the server copy. */
  async sync(): Promise<void> {
    await this.whileActive(async () => {
      await this.prepare();
      this.announce(await this.engine.sync());
      await this.confirmed();
    });
  }

  async getStatus(): Promise<BackupStatus> {
    const stored = await getSecureJson<StoredRecoveryCode>(this.secure, 'recovery_code');
    const ownCode = stored && stored.userId === (await this.meta.get('backup_user_id'));
    return {
      lastSyncedAt: await this.meta.get('last_synced_at'),
      pendingChanges: await this.engine.pendingChangeCount(),
      recoveryCode: ownCode ? stored.code : null,
      recoveryCodeSaved: ownCode ? stored.saved : false,
      transferred: (await this.meta.get('account_transferred')) !== null,
    };
  }

  async syncNow(): Promise<void> {
    await this.exclusive(() => this.sync());
  }

  async restore(code: string): Promise<RestoreResult> {
    if (!isWellFormedRecoveryCode(code)) {
      return { status: 'invalid_code' };
    }
    return this.exclusive(async () => {
      if (await this.isTransferred()) {
        // The old account is retired; take the backup back from a fresh one.
        await this.resetAccount();
      }
      await this.prepare();
      // Local changes go up first so they are part of the merged backup.
      await this.engine.push();
      const formatted = formatRecoveryCode(code);
      const result = await this.recovery.redeemRecoveryCode(formatted);
      if (result.status !== 'restored') {
        return result;
      }
      // The server handed the code to this account; the person just typed it.
      const session = await this.sessions.getSession();
      await setSecureJson(this.secure, 'recovery_code', {
        userId: session.userId,
        code: formatted,
        saved: true,
      });
      const pulled = await this.engine.pull();
      this.announce(pulled);
      await this.confirmed();
      return { status: 'restored', words: pulled.pulledWords, sessions: pulled.pulledSessions };
    });
  }

  async markRecoveryCodeSaved(): Promise<void> {
    const stored = await getSecureJson<StoredRecoveryCode>(this.secure, 'recovery_code');
    if (stored) {
      await setSecureJson(this.secure, 'recovery_code', { ...stored, saved: true });
    }
  }

  async regenerateRecoveryCode(): Promise<void> {
    await this.exclusive(async () => {
      await this.prepare();
      await this.issueRecoveryCode();
    });
  }

  async startNewBackup(): Promise<void> {
    await this.exclusive(async () => {
      await this.resetAccount();
      await this.sync();
    });
  }

  onDataChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Signs in if needed. When the account differs from the one the local
   * synced flags refer to (first backup, or a replaced session), everything
   * is uploaded again. Issues a recovery code when the account has none here.
   */
  private async prepare(): Promise<void> {
    const session = await this.sessions.getSession();
    if ((await this.meta.get('backup_user_id')) !== session.userId) {
      await this.engine.resetSyncState();
      await this.meta.set('backup_user_id', session.userId);
    }
    const stored = await getSecureJson<StoredRecoveryCode>(this.secure, 'recovery_code');
    if (stored?.userId !== session.userId) {
      await this.issueRecoveryCode();
    }
  }

  private async issueRecoveryCode(): Promise<void> {
    const session = await this.sessions.getSession();
    const code = await this.recovery.createRecoveryCode();
    await setSecureJson(this.secure, 'recovery_code', {
      userId: session.userId,
      code,
      saved: false,
    });
  }

  private async confirmed(): Promise<void> {
    await this.meta.set('last_synced_at', this.now().toISOString());
  }

  private async isTransferred(): Promise<boolean> {
    return (await this.meta.get('account_transferred')) !== null;
  }

  /** Drops the session and transfer flag; the next backup uses a new account. */
  private async resetAccount(): Promise<void> {
    await this.sessions.signOut();
    await this.meta.remove('account_transferred');
  }

  /**
   * Runs backup work unless this install's backup moved elsewhere. Learning
   * of a transfer pauses backups instead of re-uploading into the retired
   * account or silently starting a new one.
   */
  private async whileActive(work: () => Promise<void>): Promise<void> {
    if (await this.isTransferred()) {
      return;
    }
    try {
      await work();
    } catch (error) {
      if (!(error instanceof AccountTransferredError)) {
        throw error;
      }
      await this.meta.set('account_transferred', this.now().toISOString());
      this.listeners.forEach(listener => listener());
    }
  }

  private announce(report: Pick<SyncReport, 'pulledWords' | 'pulledSessions'>): void {
    if (report.pulledWords > 0 || report.pulledSessions > 0) {
      this.listeners.forEach(listener => listener());
    }
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    return this.scheduler ? this.scheduler.exclusive(work) : work();
  }
}
