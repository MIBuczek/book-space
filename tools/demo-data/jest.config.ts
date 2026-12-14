export default {
  displayName: 'demo-data',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  // The server's schemas are decorated, so the metadata they depend on has to be loaded before
  // any module is imported — the same reason `tools/bootstrap-admin` sets this.
  setupFiles: ['reflect-metadata'],
  // The integration spec starts a real `mongod`, which exceeds Jest's 5s default on a cold CI
  // runner (the same reason `apps/server` and the other tools raise it).
  testTimeout: 120_000,
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', {tsconfig: '<rootDir>/tsconfig.spec.json'}],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../coverage/tools/demo-data',
  coverageReporters: ['html', 'json-summary'],
  collectCoverageFrom: ['src/**/*.ts'],
  coveragePathIgnorePatterns: [
    '\\.spec\\.ts$',
    // Reads `process.argv`, calls `run` and sets an exit code; the behaviour lives in
    // `run`/`parseArgs`, which are covered.
    '/src/main\\.ts$',
    // The test harness exists to start `mongod`, not to be shipped.
    '/src/testing/',
  ],
  coverageThreshold: {
    global: {
      statements: 100,
      branches: 100,
      functions: 100,
      lines: 100,
    },
  },
};
