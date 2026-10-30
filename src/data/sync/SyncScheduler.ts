export const PUSH_DEBOUNCE_MS = 2_000;

type Job = 'push' | 'sync';

/**
 * Decides when the cloud backup runs: a debounced push after local writes and
 * a full sync on demand (launch, returning to the foreground). Runs never
 * overlap; a request made during a run is queued behind it. Failures are
 * reported and otherwise ignored — the rows stay unsynced and go up next time.
 */
export class SyncScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private queued: Job | null = null;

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
      return await result;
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
    this.queued = null;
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
        () => undefined,
        error => this.onError(error),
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
