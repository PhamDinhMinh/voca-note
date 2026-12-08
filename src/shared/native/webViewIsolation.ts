import { NativeModules, Platform } from 'react-native';

interface WebViewIsolationModule {
  setAllowlist(origins: string[]): Promise<boolean>;
}

const native: WebViewIsolationModule | undefined =
  NativeModules.WebViewIsolation;

/**
 * Lets the given origins use SharedArrayBuffer and other cross-origin-isolated
 * APIs inside the app's WebViews (Android only; pages must also send a
 * Document-Isolation-Policy header). Only list origins you trust: WebView runs
 * every page in one renderer process. Resolves null off Android, where there
 * is nothing to set, and false when this device's WebView is too old.
 */
export async function allowCrossOriginIsolation(
  origins: string[],
): Promise<boolean | null> {
  if (Platform.OS !== 'android') return null;
  if (!native) return false;
  return native.setAllowlist(origins);
}

/** "https://host[:port]" of a URL, or null when it is not http(s). */
export function originOf(url: string): string | null {
  const match = /^(https?:\/\/[^/?#]+)/i.exec(url.trim());
  return match ? match[1].toLowerCase() : null;
}
