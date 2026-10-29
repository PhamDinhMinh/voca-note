import { open } from '@op-engineering/op-sqlite';
import type { SqlDatabase, SqlExecutor, SqlResult, SqlValue } from './types';
import { runMigrations } from './migrations';

const DATABASE_NAME = 'vocanote.sqlite';

type OpDb = ReturnType<typeof open>;
type OpExecutor = { execute: OpDb['execute'] };

function toResult(result: { rows: Record<string, unknown>[]; rowsAffected: number }): SqlResult {
  return { rows: result.rows ?? [], rowsAffected: result.rowsAffected ?? 0 };
}

function wrapExecutor(target: OpExecutor): SqlExecutor {
  return {
    async execute(sql: string, params: SqlValue[] = []) {
      return toResult(await target.execute(sql, params));
    },
  };
}

export function createOpSqliteDatabase(db: OpDb): SqlDatabase {
  const executor = wrapExecutor(db);
  return {
    execute: executor.execute,
    async transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      let value: T | undefined;
      await db.transaction(async tx => {
        value = await work(wrapExecutor(tx));
      });
      return value as T;
    },
    close() {
      db.close();
    },
  };
}

/** Opens the on-device database and brings its schema up to date. */
export async function openAppDatabase(): Promise<SqlDatabase> {
  const database = createOpSqliteDatabase(open({ name: DATABASE_NAME }));
  await runMigrations(database);
  return database;
}
