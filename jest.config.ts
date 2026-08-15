/**
 * Jest configuration.
 *
 * ── THE TWO INSTRUMENTS ──────────────────────────────────────────────────────────────────────
 * `coverageThreshold` answers "is this code EXECUTED by a test". `npm run test:mutation` answers
 * "do the tests NOTICE when it changes". Coverage is the cheap check; mutation is the honest one.
 *
 * The floors below are high — 95/100 — and that is not ambition, it is what this package is. It
 * has no I/O to stub, no clock, no network and no database: every function takes data and returns
 * data. A gap here means a branch nobody wrote a case for, never an untestable seam.
 */

import type { Config } from 'jest';

const config: Config = {
    preset: 'ts-jest',
    clearMocks: true,
    // Istanbul rather than v8: v8 counts functions in the TRANSFORMED output and maps back, which
    // under-reports arrow functions defined inside another function — most of this codebase. The
    // babel provider instruments what the tests actually run, so the numbers mean what they say.
    coverageProvider: 'babel',
    testEnvironment: 'node',
    roots: ['<rootDir>/tests'],
    setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
    testMatch: ['**/tests/**/*.test.ts'],
    testPathIgnorePatterns: ['/node_modules/', '<rootDir>/.stryker-tmp/', '<rootDir>/dist/'],
    modulePathIgnorePatterns: ['<rootDir>/.stryker-tmp/'],

    // The source is ESM and imports its siblings with a `.js` extension, as the spec requires.
    // Under ts-jest's CommonJS transform those specifiers have to lose it again.
    moduleNameMapper: {
        '^(\\.{1,2}/.*)\\.js$': '$1'
    },

    transform: {
        '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.jest.json' }]
    },

    collectCoverageFrom: ['src/**/*.ts', '!src/**/*.d.ts'],
    coverageThreshold: {
        global: {
            statements: 95,
            branches: 95,
            functions: 100,
            lines: 95
        }
    }
};

export default config;
