/**
 * @file Type-level tests.
 *
 * The exported types are as much the public API as the runtime behaviour, and a signature that
 * quietly widens to `any` is a breaking change no runtime assertion can see: `any` satisfies every
 * call, so the unit suite stays green while consumers lose every check they had.
 *
 * ── THESE ARE ENFORCED BY `tsc`, NOT BY JEST ─────────────────────────────────────────────────
 * `isolatedModules` in `tsconfig.json` puts ts-jest in transpile-only mode, so a type error here
 * never fails a jest run. `npm run test:types` is what makes this file mean anything, and it is
 * wired into CI as its own job. `expectTypeOf` compiles away to nothing, hence the one runtime
 * assertion at the bottom of each block — without it jest reports an empty suite.
 */

import { expectTypeOf } from 'expect-type';
import * as api from '../src/index';
import type {
    CollectionRequest,
    CollectionTool,
    Contract,
    GenerateOptions,
    GenerateResult,
    Json,
    PathItem,
    Probe,
    Scaffolding,
    Section,
    ValueSources
} from '../src/index';

describe('the exported type surface', () => {
    test('nothing on the entry point is typed as any', () => {
        // `any` is the failure that hides all the others: it would satisfy every assertion below,
        // so it has to be ruled out first.
        expectTypeOf(api.generateCollections).not.toBeAny();
        expectTypeOf(api.loadSpec).not.toBeAny();
        expectTypeOf(api.loadProbes).not.toBeAny();
        expectTypeOf(api.exampleFor).not.toBeAny();
        expectTypeOf(api.stableId).not.toBeAny();
        expect(typeof api.generateCollections).toBe('function');
    });

    test('generateCollections takes options and returns a result', () => {
        expectTypeOf(api.generateCollections).parameters.toEqualTypeOf<[GenerateOptions]>();
        expectTypeOf(api.generateCollections).returns.toEqualTypeOf<GenerateResult>();
        expect(true).toBe(true);
    });

    /*
     * `spec` and `collection` are what nothing can be generated without; every other field has a
     * default. Stating it here is what stops a refactor quietly making one of them optional, which
     * would turn a compile error into a runtime one for every consumer.
     */
    test('only spec, sections and collection are required to generate', () => {
        expectTypeOf<GenerateOptions>().toHaveProperty('spec').toEqualTypeOf<Contract>();
        expectTypeOf<GenerateOptions>().toHaveProperty('sections').toEqualTypeOf<Section[]>();
        expectTypeOf<Required<GenerateOptions>>()
            .toHaveProperty('targets')
            .toEqualTypeOf<readonly CollectionTool[]>();

        const minimal: GenerateOptions = {
            spec: { paths: {} },
            sections: [],
            collection: { name: 'x' }
        };
        expect(minimal.probes).toBeUndefined();
    });

    test('a tool name is the closed set of four, not an open string', () => {
        expectTypeOf<CollectionTool>().toEqualTypeOf<
            'bruno' | 'insomnia' | 'mockoon' | 'postman'
        >();
        expectTypeOf<CollectionTool>().not.toEqualTypeOf<string>();
        expect(api.COLLECTION_TOOLS).toEqual(['bruno', 'insomnia', 'mockoon', 'postman']);
    });

    // A result is keyed by tool and every key is optional, because `targets` may narrow the run.
    // A caller reading `bundles.bruno` must be made to handle the run that did not emit it.
    test('a bundle is optional per tool, and a string when present', () => {
        expectTypeOf<GenerateResult['bundles']>().toEqualTypeOf<
            Partial<Record<CollectionTool, string>>
        >();
        expectTypeOf<GenerateResult['scaffolding'][CollectionTool]>().toEqualTypeOf<
            Scaffolding | undefined
        >();
        expectTypeOf<GenerateResult['requests']>().toEqualTypeOf<CollectionRequest[]>();
        expect(true).toBe(true);
    });

    test('a value source is a recursive Json rather than an escape hatch', () => {
        expectTypeOf<ValueSources['byProperty']>().toEqualTypeOf<
            Record<string, Json> | undefined
        >();
        expectTypeOf<ValueSources['pathParam']>().toEqualTypeOf<
            ((name: string, template: string) => Json | undefined) | undefined
        >();
        expectTypeOf<Json>().not.toBeAny();
        expect(true).toBe(true);
    });

    // A probe's `auth` is a literal, not a boolean and not a free string: `auth: 'Bearer'` has to
    // be a compile error, because at runtime it would silently produce an unauthenticated request.
    test('a probe declares bearer auth as a literal', () => {
        expectTypeOf<Probe['auth']>().toEqualTypeOf<'bearer' | undefined>();
        expectTypeOf<Probe['body']>().toEqualTypeOf<Json | undefined>();
        expect(true).toBe(true);
    });

    test('a path item reads as its methods, not as an index signature', () => {
        expectTypeOf<PathItem>().toHaveProperty('get');
        expectTypeOf<PathItem>().toHaveProperty('parameters');
        // @ts-expect-error — `options` is not one of the five methods this package emits.
        expectTypeOf<PathItem>().toHaveProperty('options');
        expect(api.HTTP_METHODS).toEqual(['get', 'post', 'put', 'patch', 'delete']);
    });

    test('loaders return the parsed shape rather than unknown', () => {
        expectTypeOf(api.loadSpec).toEqualTypeOf<(file: string) => Contract>();
        expectTypeOf(api.loadProbes).toEqualTypeOf<(file: string) => Probe[]>();
        expect(true).toBe(true);
    });
});
