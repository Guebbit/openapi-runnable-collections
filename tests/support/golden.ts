/**
 * @file The golden fixtures: four complete documents, generated from `fixture.ts` and committed.
 *
 * ── WHY THEY EXIST, WHEN 200 STRUCTURAL ASSERTIONS ALREADY PASS ──────────────────────────────
 * An emitter is a large object literal. Most of what it writes is CONSTANT — `"bodyType":
 * "INLINE"`, `"latency": 0`, `disableTemplating: false`, `encodeUrl: true` — fields the tools read
 * and a structural test has no reason to name. Mutation testing measured the gap precisely: with
 * only structural assertions, 161 mutants inside the emitters survived, because changing a
 * constant nobody asserts on changes nothing anybody checks.
 *
 * A golden file asserts every byte, so any mutant that changes any output at all fails. That is
 * the same guarantee the package promises its users — regenerate and get an identical document —
 * so the fixtures are not merely a test technique here, they ARE the property under test.
 *
 * ── WHEN ONE FAILS ───────────────────────────────────────────────────────────────────────────
 * Read the diff before regenerating. A golden diff is either a change you meant to make or a bug
 * you just introduced, and `npm run test:golden:update` cannot tell you which.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { CollectionTool } from '../../src/types';

/** Where the fixtures live. The same directory `scripts/update-golden.ts` writes them to. */
export const GOLDEN_DIR = path.join(__dirname, '..', 'golden');

/** Tool → its fixture's filename, each carrying the extension that tool's importer expects. */
export const GOLDEN_FILES: Record<CollectionTool, string> = {
    bruno: 'contract.bruno.yml',
    insomnia: 'contract.insomnia.yaml',
    mockoon: 'contract.mockoon.json',
    postman: 'contract.postman.json'
};

/**
 * Where one tool's fixture sits on disk.
 *
 * @param tool - the dialect
 * @returns the absolute path to its golden file
 */
export const goldenPath = (tool: CollectionTool): string =>
    path.join(GOLDEN_DIR, GOLDEN_FILES[tool]);

/**
 * One tool's fixture, as the text a fresh generation is compared against byte for byte.
 *
 * @param tool - the dialect
 * @returns the file's contents
 * @throws if the fixture is missing, which means `npm run test:golden:update` has never run
 */
export const readGolden = (tool: CollectionTool): string => readFileSync(goldenPath(tool), 'utf8');
