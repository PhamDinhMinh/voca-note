import type { SecureKey, SecureStore } from '../data/sync/secureStore';

/** In-memory SecureStore for tests. */
export class MemorySecureStore implements SecureStore {
  readonly values = new Map<SecureKey, string>();

  async get(key: SecureKey): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async set(key: SecureKey, value: string): Promise<void> {
    this.values.set(key, value);
  }

  async remove(key: SecureKey): Promise<void> {
    this.values.delete(key);
  }
}
