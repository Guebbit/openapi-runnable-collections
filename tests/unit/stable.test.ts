/**
 * @file Determinism, asserted rather than assumed.
 *
 * This is the property the whole package is sold on: a regenerated collection is byte-identical
 * unless the contract moved. If these break, a repo committing its collections gets a diff on
 * every run and stops reading them.
 */

import { DEFAULT_GENERATED_AT, stableId, stableUuid } from '../../src/stable';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('stableId', () => {
    it('returns the same id for the same seed, every time', () => {
        expect(stableId('GET /products')).toBe(stableId('GET /products'));
    });

    it('returns different ids for different seeds', () => {
        expect(stableId('GET /products')).not.toBe(stableId('POST /products'));
    });

    it('is 32 hex characters, which is what the tools own ids look like', () => {
        expect(stableId('anything')).toMatch(/^[0-9a-f]{32}$/);
    });
});

describe('stableUuid', () => {
    it('is stable for a seed', () => {
        expect(stableUuid('GET /cart')).toBe(stableUuid('GET /cart'));
    });

    it('produces a string that passes a v4 uuid check', () => {
        // Mockoon and Postman validate the shape, not the entropy.
        for (const seed of ['a', 'GET /products', 'POST /account/login', ''])
            expect(stableUuid(seed)).toMatch(UUID_V4);
    });

    it('distinguishes seeds that differ only in their suffix', () => {
        expect(stableUuid('GET /x 200')).not.toBe(stableUuid('GET /x 404'));
    });
});

describe('DEFAULT_GENERATED_AT', () => {
    it('is a fixed instant rather than a clock reading', () => {
        expect(DEFAULT_GENERATED_AT).toBe(Date.UTC(2026, 0, 1));
    });
});
