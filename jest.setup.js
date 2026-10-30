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

jest.mock('react-native-device-info', () =>
  require('react-native-device-info/jest/react-native-device-info-mock'),
);
