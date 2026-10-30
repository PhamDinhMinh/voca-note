import type { SqlExecutor } from '../database/types';

export type SyncMetaKey =
  | 'auth_session'
  /** Account the local `synced` flags refer to. */
  | 'backup_user_id'
  | 'recovery_code'
  | 'recovery_code_saved'
  | 'last_synced_at';

/** Small key/value store for backup state, kept in the app's SQLite file. */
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

  async getJson<T>(key: SyncMetaKey): Promise<T | null> {
    const value = await this.get(key);
    if (value === null) {
      return null;
    }
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }

  setJson(key: SyncMetaKey, value: unknown): Promise<void> {
    return this.set(key, JSON.stringify(value));
  }
}
