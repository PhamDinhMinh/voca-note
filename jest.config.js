module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['./jest.setup.js'],
  moduleNameMapper: {
    // The package's "react-native" export is untranspiled .mjs; use its CJS build.
    '^lucide-react-native$': '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|react-native-screens|react-native-safe-area-context|react-native-svg|lucide-react-native|@op-engineering)/)',
  ],
  // fixtures/ holds code from earlier releases that tests run against, not tests.
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/', '/__tests__/fixtures/'],
};
