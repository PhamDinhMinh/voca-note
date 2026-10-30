import {
  PUSH_DEBOUNCE_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  SyncScheduler,
} from '../../src/data/sync/SyncScheduler';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('SyncScheduler', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('debounces pushes after a burst of writes', async () => {
    const engine = { push: jest.fn().mockResolvedValue({}), sync: jest.fn() };
    const scheduler = new SyncScheduler(engine as never);
    scheduler.requestPush();
    jest.advanceTimersByTime(PUSH_DEBOUNCE_MS - 1);
    scheduler.requestPush();
    jest.advanceTimersByTime(PUSH_DEBOUNCE_MS - 1);
    expect(engine.push).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(engine.push).toHaveBeenCalledTimes(1);
  });

  it('never overlaps runs and queues one follow-up', async () => {
    const first = deferred();
    const engine = {
      push: jest.fn().mockResolvedValue({}),
      sync: jest.fn().mockReturnValueOnce(first.promise).mockResolvedValue({}),
    };
    const scheduler = new SyncScheduler(engine as never);
    const running = scheduler.syncNow();
    scheduler.syncNow();
    scheduler.requestPush();
    jest.advanceTimersByTime(PUSH_DEBOUNCE_MS);
    expect(engine.sync).toHaveBeenCalledTimes(1);
    expect(engine.push).not.toHaveBeenCalled();

    first.resolve();
    await running;
    await Promise.resolve();
    // The queued push folded into the queued full sync.
    expect(engine.sync).toHaveBeenCalledTimes(2);
    expect(engine.push).not.toHaveBeenCalled();
  });

  it('reports failures without throwing', async () => {
    const onError = jest.fn();
    const engine = { push: jest.fn(), sync: jest.fn().mockRejectedValue(new Error('offline')) };
    await new SyncScheduler(engine as never, onError).syncNow();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'offline' }));
  });

  it('retries failed runs with exponential backoff until one succeeds', async () => {
    const onError = jest.fn();
    const sync = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValue({});
    const scheduler = new SyncScheduler({ push: jest.fn(), sync }, onError);
    await scheduler.syncNow();
    expect(onError).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(RETRY_BASE_MS - 1);
    expect(sync).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(sync).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(RETRY_BASE_MS * 2);
    expect(sync).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS * 2);
    expect(sync).toHaveBeenCalledTimes(3);
    scheduler.dispose();
  });

  it('caps the retry delay', async () => {
    const sync = jest.fn().mockRejectedValue(new Error('offline'));
    const scheduler = new SyncScheduler({ push: jest.fn(), sync });
    await scheduler.syncNow();
    // Past the doubling phase every gap is RETRY_MAX_MS: one retry per window.
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS * 4);
    const settled = sync.mock.calls.length;
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(sync).toHaveBeenCalledTimes(settled + 1);
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(sync).toHaveBeenCalledTimes(settled + 2);

    scheduler.dispose();
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS * 4);
    expect(sync).toHaveBeenCalledTimes(settled + 2);
  });
});
