#!/usr/bin/env tsx
/**
 * @file Regenerate the committed golden fixtures — `npm run test:golden:update`.
 *
 * Run this only after reading the diff the failing test showed you. A golden file is the record of
 * what this package produces; overwriting one turns a failing assertion into a passing one whether
 * or not the change was intended, which is the single way a golden suite stops being worth having.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { generateCollections } from '../src/index.js';
import { fixtureOptions } from '../tests/support/fixture.js';
import { COLLECTION_TOOLS } from '../src/types.js';

/** Where the fixtures live. The same directory `tests/support/golden.ts` reads them back from. */
const GOLDEN_DIR = path.join(import.meta.dirname, '..', 'tests', 'golden');

/** Tool → its fixture's filename, each carrying the extension that tool's importer expects. */
const FILES: Record<string, string> = {
    bruno: 'contract.bruno.yml',
    insomnia: 'contract.insomnia.yaml',
    mockoon: 'contract.mockoon.json',
    postman: 'contract.postman.json'
};

const { bundles } = generateCollections(fixtureOptions());

mkdirSync(GOLDEN_DIR, { recursive: true });

for (const tool of COLLECTION_TOOLS) {
    const file = path.join(GOLDEN_DIR, FILES[tool]!);
    writeFileSync(file, bundles[tool]!);
    console.info(`[golden] wrote ${path.relative(process.cwd(), file)}`);
}
