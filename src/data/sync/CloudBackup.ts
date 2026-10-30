import type { AuthSessionManager } from './supabaseAuth';
import type { SyncEngine, SyncReport } from './SyncEngine';
import type { SyncMetaStore } from './syncMetaStore';
import type { SyncScheduler } from './SyncScheduler';
import type { RecoveryApi } from './types';
import { formatRecoveryCode, isWellFormedRecoveryCode } from '../../domain/backup/recoveryCode';

export interface BackupStatus {
  lastSyncedAt: string | null;
  /** Shown as XXXX-XXXX-XXXX-XXXX; null until the first backup reaches the server. */
  recoveryCode: string | null;
  recoveryCodeSaved: boolean;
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
}

/**
 * Supabase-backed BackupService. Each install signs in anonymously; the
 * session, not anything about the device, is what the server trusts.
 */
export class CloudBackup implements BackupService {
  private scheduler: SyncScheduler | null = null;

  constructor(
    private readonly engine: SyncEngine,
    private readonly sessions: AuthSessionManager,
    private readonly recovery: RecoveryApi,
    private readonly meta: SyncMetaStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Lets syncNow and restore take turns with background runs. */
  attach(scheduler: SyncScheduler): void {
    this.scheduler = scheduler;
  }

  /** Background job: upload local changes. */
  async push(): Promise<void> {
    await this.prepare();
    await this.engine.push();
    await this.meta.set('last_synced_at', this.now().toISOString());
  }

  /** Background job: upload, then merge the server copy. */
  async sync(): Promise<SyncReport> {
    await this.prepare();
    const report = await this.engine.sync();
    await this.meta.set('last_synced_at', this.now().toISOString());
    return report;
  }

  async getStatus(): Promise<BackupStatus> {
    const code = await this.meta.get('recovery_code');
    return {
      lastSyncedAt: await this.meta.get('last_synced_at'),
      recoveryCode: code,
      recoveryCodeSaved: (await this.meta.get('recovery_code_saved')) === '1',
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
      await this.prepare();
      // Local changes go up first so they are part of the merged backup.
      await this.engine.push();
      const result = await this.recovery.redeemRecoveryCode(formatRecoveryCode(code));
      if (result.status !== 'restored') {
        return result;
      }
      // The server handed the code to this account; the person just typed it.
      await this.meta.set('recovery_code', formatRecoveryCode(code));
      await this.meta.set('recovery_code_saved', '1');
      const pulled = await this.engine.pull();
      await this.meta.set('last_synced_at', this.now().toISOString());
      return { status: 'restored', words: pulled.pulledWords, sessions: pulled.pulledSessions };
    });
  }

  async markRecoveryCodeSaved(): Promise<void> {
    await this.meta.set('recovery_code_saved', '1');
  }

  /**
   * Signs in if needed. When the account differs from the one the local
   * synced flags refer to (first backup, or a replaced session), everything
   * is uploaded again and a new recovery code is issued for the account.
   */
  private async prepare(): Promise<void> {
    const session = await this.sessions.getSession();
    if ((await this.meta.get('backup_user_id')) !== session.userId) {
      await this.engine.resetSyncState();
      await this.meta.remove('recovery_code');
      await this.meta.remove('recovery_code_saved');
      await this.meta.set('backup_user_id', session.userId);
    }
    if ((await this.meta.get('recovery_code')) === null) {
      await this.meta.set('recovery_code', await this.recovery.createRecoveryCode());
    }
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    return this.scheduler ? this.scheduler.exclusive(work) : work();
  }
}
