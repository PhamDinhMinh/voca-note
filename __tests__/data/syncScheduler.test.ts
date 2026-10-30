import { PUSH_DEBOUNCE_MS, SyncScheduler } from '../../src/data/sync/SyncScheduler';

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
});
