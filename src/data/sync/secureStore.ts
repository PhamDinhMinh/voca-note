import * as Keychain from 'react-native-keychain';

/** Credentials kept out of the SQLite file. */
export type SecureKey = 'auth_session' | 'recovery_code';

export interface SecureStore {
  get(key: SecureKey): Promise<string | null>;
  set(key: SecureKey, value: string): Promise<void>;
  remove(key: SecureKey): Promise<void>;
}

const SERVICE_PREFIX = 'vocanote.backup.';

/**
 * iOS Keychain / Android Keystore storage for the backup credentials.
 *
 * iOS items are readable after the first unlock (so background syncs work)
 * and never leave the device. iOS usually keeps Keychain items when the app
 * is deleted, so a reinstall there may find its session and restore on its
 * own; Android always clears them, and the recovery code is the way back.
 */
export class KeychainSecureStore implements SecureStore {
  async get(key: SecureKey): Promise<string | null> {
    const entry = await Keychain.getGenericPassword({ service: SERVICE_PREFIX + key });
    return entry ? entry.password : null;
  }

  async set(key: SecureKey, value: string): Promise<void> {
    const saved = await Keychain.setGenericPassword(key, value, {
      service: SERVICE_PREFIX + key,
      accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
    });
    if (!saved) {
      throw new Error(`Could not store ${key} securely`);
    }
  }

  async remove(key: SecureKey): Promise<void> {
    await Keychain.resetGenericPassword({ service: SERVICE_PREFIX + key });
  }
}

export async function getSecureJson<T>(store: SecureStore, key: SecureKey): Promise<T | null> {
  const value = await store.get(key);
  if (value === null) {
    return null;
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function setSecureJson(store: SecureStore, key: SecureKey, value: unknown): Promise<void> {
  return store.set(key, JSON.stringify(value));
}
