import type { SqlExecutor } from '../database/types';

export type SyncMetaKey =
  /** Account the local `synced` flags refer to. */
  | 'backup_user_id'
  | 'last_synced_at'
  /** Set when the recovery code was used on another install. */
  | 'account_transferred';

/**
 * Small key/value store for non-secret backup state, kept in the app's
 * SQLite file. Credentials live in SecureStore instead.
 */
export class SyncMetaStore {
  constructor(private readonly db: SqlExecutor) {}

  async get(key: SyncMetaKey): Promise<string | null> {
    const { rows } = await this.db.execute('SELECT value FROM sync_meta WHERE key = ?', [key]);
    return rows.length ? String(rows[0].value) : null;
  }

  async set(key: SyncMetaKey, value: string): Promise<void> {
    await this.db.execute('INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)', [
      key,
      value,
    ]);
  }

  async remove(key: SyncMetaKey): Promise<void> {
    await this.db.execute('DELETE FROM sync_meta WHERE key = ?', [key]);
  }
}
