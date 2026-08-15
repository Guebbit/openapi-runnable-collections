#!/usr/bin/env tsx
/**
 * @file Runs Stryker — `npm run test:mutation`.
 *
 * A wrapper rather than a bare `stryker run`, for one job a committed JSON config cannot do:
 * `concurrency` and the per-worker heap are properties of the MACHINE, not of the project. Both
 * are read here from `.env` — via Node's own `process.loadEnvFile()`, since npm scripts do not
 * otherwise see it — so a laptop and a 16-core desktop can disagree without either editing a
 * tracked file.
 *
 * An explicit CLI flag always wins over the environment, which is what keeps a CI workflow's
 * `--concurrency 2` authoritative on a runner that has no `.env` at all.
 */

import { spawn } from 'node:child_process';

try {
    process.loadEnvFile();
} catch {
    /* no .env in this checkout — CI is the normal case */
}

/** Everything after `npm run test:mutation --`, forwarded to Stryker untouched. */
const passthrough = process.argv.slice(2);

/**
 * Did the caller already spell this flag out on the command line?
 *
 * Matched as a prefix so `--concurrency 4` and `--concurrency=4` both count — this is what keeps
 * an explicit flag authoritative over the environment.
 *
 * @param flag - the flag to look for, such as `--concurrency`
 * @returns true when any forwarded argument starts with it
 */
const wasPassed = (flag: string): boolean =>
    passthrough.some((argument) => argument.startsWith(flag));

/**
 * A positive integer from the environment.
 *
 * @param value - the raw environment value, possibly unset or padded with whitespace
 * @returns the number, or `undefined` when unset, empty, non-numeric, fractional or not positive
 */
const positiveInteger = (value: string | undefined): number | undefined => {
    const parsed = Number(value?.trim());
    return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
};

/** How many Stryker workers this machine runs, when `.env` says. */
const concurrency = positiveInteger(process.env.STRYKER_CONCURRENCY);

/** The heap ceiling each worker gets, when `.env` says. */
const heapMb = positiveInteger(process.env.STRYKER_WORKER_HEAP_MB);

/** `stryker run`, plus the environment's concurrency unless the caller named its own. */
const strykerArguments = [
    'run',
    ...(concurrency && !wasPassed('--concurrency') ? ['--concurrency', String(concurrency)] : []),
    ...passthrough
];

/*
 * `--max-old-space-size` is containment, not a cure: it decides how quickly a runaway worker
 * announces itself rather than whether one exists. Left unset, Node derives its own limit from
 * total system RAM, which on a large machine means several workers each believing they may take
 * most of it.
 *
 * The caller's own `NODE_OPTIONS` comes first, so nothing already set is dropped.
 */
const nodeOptions = [process.env.NODE_OPTIONS, heapMb && `--max-old-space-size=${heapMb}`]
    .filter(Boolean)
    .join(' ');

/** Stryker itself, inheriting this terminal so its progress bar stays live. */
const child = spawn('npx', ['stryker', ...strykerArguments], {
    stdio: 'inherit',
    env: { ...process.env, ...(nodeOptions ? { NODE_OPTIONS: nodeOptions } : {}) }
});

// Stryker's own exit status is the result of the run, so it has to be this script's too — a
// wrapper that always exits 0 turns a failing mutation gate into a passing CI step.
child.on('exit', (code) => process.exit(code ?? 1));
