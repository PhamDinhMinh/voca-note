import Database from 'better-sqlite3';
import type { SqlDatabase, SqlExecutor, SqlValue } from '../data/database/types';
import { runMigrations } from '../data/database/migrations';

/**
 * SqlDatabase backed by better-sqlite3 so repository tests run real SQL.
 * Pass a file path to test persistence across "restarts".
 */
export function createBetterSqliteDatabase(filename = ':memory:'): SqlDatabase {
  const db = new Database(filename);
  db.pragma('foreign_keys = ON');

  const executor: SqlExecutor = {
    async execute(sql: string, params: SqlValue[] = []) {
      const statement = db.prepare(sql);
      if (statement.reader) {
        return { rows: statement.all(...params) as Record<string, unknown>[], rowsAffected: 0 };
      }
      const info = statement.run(...params);
      return { rows: [], rowsAffected: info.changes };
    },
  };

  let queue: Promise<unknown> = Promise.resolve();

  return {
    execute: executor.execute,
    transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const run = async () => {
        db.exec('BEGIN');
        try {
          const value = await work(executor);
          db.exec('COMMIT');
          return value;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      };
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    },
    close() {
      db.close();
    },
  };
}

export async function createMigratedTestDatabase(filename?: string): Promise<SqlDatabase> {
  const db = createBetterSqliteDatabase(filename);
  await runMigrations(db);
  return db;
}
