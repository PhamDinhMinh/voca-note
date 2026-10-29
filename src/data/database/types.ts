export type SqlValue = string | number | null;
export type SqlRow = Record<string, unknown>;

export interface SqlResult {
  rows: SqlRow[];
  rowsAffected: number;
}

export interface SqlExecutor {
  execute(sql: string, params?: SqlValue[]): Promise<SqlResult>;
}

/**
 * Minimal database contract used by repositories. Implemented by op-sqlite on
 * device and by better-sqlite3 in tests, so SQL is exercised for real in both.
 */
export interface SqlDatabase extends SqlExecutor {
  /** Runs `work` atomically; any thrown error rolls the transaction back. */
  transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): void;
}
