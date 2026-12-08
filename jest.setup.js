/* eslint-env jest */
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

// The native SQLite module is unavailable under Jest. Tests use the
// better-sqlite3 adapter in src/test-utils instead.
jest.mock('@op-engineering/op-sqlite', () => ({
  open: jest.fn(() => {
    throw new Error('op-sqlite is not available in tests');
  }),
}));

jest.mock('react-native-get-random-values', () => ({}));

// Keychain/Keystore are native; tests get an in-memory stand-in.
jest.mock('react-native-keychain', () => {
  const items = new Map();
  return {
    ACCESSIBLE: { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AccessibleAfterFirstUnlockThisDeviceOnly' },
    STORAGE_TYPE: { AES_GCM_NO_AUTH: 'KeystoreAESGCM_NoAuth' },
    getGenericPassword: jest.fn(async ({ service }) =>
      items.has(service) ? { service, username: 'vocanote', password: items.get(service) } : false,
    ),
    setGenericPassword: jest.fn(async (_username, password, { service }) => {
      items.set(service, password);
      return { service, storage: 'KeystoreAESGCM_NoAuth' };
    }),
    resetGenericPassword: jest.fn(async ({ service }) => items.delete(service)),
  };
});

// WebView is native; tests render a plain View in its place.
jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  const WebView = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({ reload: jest.fn() }));
    return React.createElement(View, { testID: 'webview-mock', ...props });
  });
  return { __esModule: true, WebView, default: WebView };
});
