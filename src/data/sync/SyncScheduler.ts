export const PUSH_DEBOUNCE_MS = 2_000;
/** First automatic retry after a failed run; doubles up to RETRY_MAX_MS. */
export const RETRY_BASE_MS = 30_000;
export const RETRY_MAX_MS = 15 * 60_000;

type Job = 'push' | 'sync';

/**
 * Decides when the cloud backup runs: a debounced push after local writes and
 * a full sync on demand (launch, returning to the foreground). Runs never
 * overlap; a request made during a run is queued behind it. A failed run
 * (offline, timeout, server error) is reported and retried as a full sync
 * with exponential backoff; the rows stay unsynced until a run succeeds.
 */
export class SyncScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private queued: Job | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;

  constructor(
    private readonly engine: { push(): Promise<unknown>; sync(): Promise<unknown> },
    private readonly onError: (error: unknown) => void = () => {},
  ) {}

  /** Call after any local write. */
  requestPush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.run('push');
    }, PUSH_DEBOUNCE_MS);
  }

  /** Pushes and pulls now (or right after the current run). */
  syncNow(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    return this.run('sync');
  }

  /**
   * Runs `work` once no sync is in flight and keeps others out until it is
   * done. Unlike scheduled runs, its result and errors reach the caller.
   */
  async exclusive<T>(work: () => Promise<T>): Promise<T> {
    while (this.running) {
      await this.running;
    }
    const result = work();
    this.running = result.then(
      () => undefined,
      () => undefined,
    );
    try {
      const value = await result;
      this.succeeded();
      return value;
    } finally {
      this.running = null;
      const next = this.queued;
      this.queued = null;
      if (next) {
        this.run(next);
      }
    }
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.clearRetry();
    this.queued = null;
  }

  private clearRetry(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private succeeded(): void {
    this.failures = 0;
    this.clearRetry();
  }

  private failed(error: unknown): void {
    this.onError(error);
    this.failures++;
    this.clearRetry();
    const delay = Math.min(RETRY_BASE_MS * 2 ** (this.failures - 1), RETRY_MAX_MS);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.run('sync');
    }, delay);
  }

  private run(job: Job): Promise<void> {
    if (this.running) {
      // A full sync covers a push, so keep the larger job.
      this.queued = this.queued === 'sync' || job === 'sync' ? 'sync' : 'push';
      return this.running;
    }
    const work = job === 'sync' ? this.engine.sync() : this.engine.push();
    this.running = work
      .then(
        () => this.succeeded(),
        error => this.failed(error),
      )
      .finally(() => {
        this.running = null;
        const next = this.queued;
        this.queued = null;
        if (next) {
          this.run(next);
        }
      });
    return this.running;
  }
}
