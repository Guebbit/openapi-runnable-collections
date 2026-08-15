/**
 * @file The public API surface.
 *
 * Everything a consumer can reach goes through the barrel, so the barrel is a contract in its own
 * right: a re-export dropped in a refactor is a breaking change that no other test in this suite
 * would notice — every one of them imports the source module directly.
 */

import * as api from '../../src/index';
import { dereference, loadSpec, sectionsFromTags } from '../../src/spec';
import { applyTokens, applyTokensDeep, loadProbeSections, loadProbes } from '../../src/probes';
import { DEFAULT_FORMATS, defaultEnvelope, exampleFor, scalarFor } from '../../src/values';
import { DEFAULT_GENERATED_AT, stableId, stableUuid } from '../../src/stable';
import { COLLECTION_TOOLS, HTTP_METHODS } from '../../src/types';

describe('the package barrel', () => {
    it('exports the entry point', () => {
        expect(typeof api.generateCollections).toBe('function');
    });

    it.each([
        ['loadSpec', loadSpec],
        ['sectionsFromTags', sectionsFromTags],
        ['dereference', dereference],
        ['loadProbes', loadProbes],
        ['loadProbeSections', loadProbeSections],
        ['applyTokens', applyTokens],
        ['applyTokensDeep', applyTokensDeep],
        ['defaultEnvelope', defaultEnvelope],
        ['exampleFor', exampleFor],
        ['scalarFor', scalarFor],
        ['stableId', stableId],
        ['stableUuid', stableUuid]
    ])('re-exports %s as the very same function', (name, implementation) => {
        expect(api[name as keyof typeof api]).toBe(implementation);
    });

    it.each([
        ['DEFAULT_FORMATS', DEFAULT_FORMATS],
        ['DEFAULT_GENERATED_AT', DEFAULT_GENERATED_AT],
        ['COLLECTION_TOOLS', COLLECTION_TOOLS],
        ['HTTP_METHODS', HTTP_METHODS]
    ])('re-exports the %s constant', (name, value) => {
        expect(api[name as keyof typeof api]).toBe(value);
    });

    it('names all four tools, in a fixed order', () => {
        expect(api.COLLECTION_TOOLS).toEqual(['bruno', 'insomnia', 'mockoon', 'postman']);
    });
});
