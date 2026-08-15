/**
 * @file Byte-identity against four committed documents.
 *
 * The strongest assertion in the suite and the cheapest to read: generate from the fixture, and
 * every byte must match what is on disk. It is also the property the package promises its users,
 * stated as a test rather than as a claim.
 *
 * See `tests/support/golden.ts` for why structural assertions do not replace this.
 */

import { generateCollections, COLLECTION_TOOLS } from '../../src/index';
import { fixtureOptions } from '../support/fixture';
import { GOLDEN_FILES, readGolden } from '../support/golden';

describe('golden fixtures', () => {
    it.each(COLLECTION_TOOLS)('%s matches its committed document byte for byte', (tool) => {
        // If this fails, READ THE DIFF before running `npm run test:golden:update`.
        expect(generateCollections(fixtureOptions()).bundles[tool]).toBe(readGolden(tool));
    });

    it('covers every tool the package emits', () => {
        expect(Object.keys(GOLDEN_FILES).toSorted()).toEqual([...COLLECTION_TOOLS].toSorted());
    });
});
