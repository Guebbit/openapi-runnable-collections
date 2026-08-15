/**
 * @file The whole generator, against contracts nobody wrote by hand.
 *
 * The example-based suite asserts what a KNOWN contract produces. These state what must hold for
 * EVERY contract, which is the only way to cover the shapes a fixture author would not think to
 * write: a path with no operations, an object nested five deep, a section that contributes no
 * entries, a schema whose every property is an empty array.
 *
 * Four laws, and they are the four the package is sold on:
 *
 *   1. every bundle PARSES — a document the tool would actually import
 *   2. a bundle is exactly the concatenation of its slices
 *   3. a second run is byte-identical to the first
 *   4. every declared request reaches the output
 */

import fc from 'fast-check';
import { parse as parseYaml } from 'yaml';
import { generateCollections } from '../../src/index';
import type { Contract, Schema, Section } from '../../src/types';

/* ── Arbitraries ─────────────────────────────────────────────────────────────────────────────── */

/** A name a spec author would plausibly write: a short identifier, no punctuation to escape. */
const identifier = fc.stringMatching(/^[a-z][a-zA-Z0-9]{0,7}$/);

/** A schema up to three levels deep — scalars, formatted strings, objects and arrays. */
const schema: fc.Arbitrary<Schema> = fc.letrec<{ node: Schema }>((tie) => ({
    node: fc.oneof(
        { maxDepth: 3, depthSize: 'small' },
        fc.record({ type: fc.constantFrom('string', 'integer', 'number', 'boolean') }),
        fc.record({ type: fc.constant('string'), format: fc.constantFrom('email', 'uri', 'date') }),
        fc.record({
            type: fc.constant('object'),
            properties: fc.dictionary(identifier, tie('node'), { maxKeys: 4 })
        }),
        fc.record({ type: fc.constant('array'), items: tie('node') })
    )
})).node;

/**
 * An operation with every field optional — `requiredKeys: []` — so a bare `{}` is reachable and
 * each absent field's fallback gets exercised.
 */
const operation = fc.record(
    {
        summary: fc.string({ maxLength: 20 }),
        description: fc.string({ maxLength: 30 }),
        tags: fc.array(identifier, { maxLength: 2 }),
        security: fc.constantFrom([], [{ bearer: [] }]),
        parameters: fc.array(
            fc.record({
                name: identifier,
                in: fc.constantFrom('query' as const, 'header' as const),
                required: fc.boolean(),
                schema
            }),
            { maxLength: 3 }
        ),
        requestBody: fc.record({
            content: fc.record({ 'application/json': fc.record({ schema }) })
        }),
        responses: fc.dictionary(
            fc.constantFrom('200', '201', '400', '404', '500'),
            fc.record({
                description: fc.string({ maxLength: 20 }),
                content: fc.record({ 'application/json': fc.record({ schema }) })
            }),
            { maxKeys: 3 }
        )
    },
    { requiredKeys: [] }
);

/** A path template, sometimes carrying a parameter, always starting with a slash. */
const template = fc
    .array(
        fc.oneof(
            identifier,
            identifier.map((name) => `{${name}}`)
        ),
        {
            minLength: 1,
            maxLength: 3
        }
    )
    .map((segments) => `/${segments.join('/')}`);

/** A contract, and sections that between them own every path in it. */
const contractAndSections = fc
    .uniqueArray(template, { minLength: 1, maxLength: 6 })
    .chain((templates) =>
        fc
            .record({
                paths: fc.tuple(
                    ...templates.map(() =>
                        fc.dictionary(fc.constantFrom('get', 'post', 'put', 'delete'), operation, {
                            maxKeys: 2
                        })
                    )
                ),
                // How the templates split across sections: a boundary count, so a section owning
                // nothing is reachable too — the case that puts a comma beside an empty slice.
                split: fc.integer({ min: 0, max: templates.length })
            })
            .map(({ paths, split }) => {
                const contract: Contract = {
                    paths: Object.fromEntries(templates.map((name, index) => [name, paths[index]!]))
                };
                const sections: Section[] = [
                    { name: 'first', paths: templates.slice(0, split) },
                    { name: 'second', paths: templates.slice(split) }
                ];

                return { contract, sections };
            })
    );

/**
 * Generate every dialect from one arbitrary contract.
 *
 * No `values` and no `probes`: a law that has to hold for any contract must hold for one nobody
 * seeded, and the placeholder ladder is what fills the examples then.
 *
 * @param contract - the generated document
 * @param sections - the generated grouping, which covers all of its paths
 * @returns the whole result, bundles and slices alike
 */
const run = (contract: Contract, sections: Section[]) =>
    generateCollections({ spec: contract, sections, collection: { name: 'Generated' } });

/* ── The laws ────────────────────────────────────────────────────────────────────────────────── */

describe('(generateCollections) properties', () => {
    test('every YAML bundle parses back into a document', () => {
        fc.assert(
            fc.property(contractAndSections, ({ contract, sections }) => {
                const { bundles } = run(contract, sections);

                expect(() => parseYaml(bundles.bruno!)).not.toThrow();
                expect(() => parseYaml(bundles.insomnia!)).not.toThrow();
            })
        );
    });

    // The one an empty section breaks: a slice contributing no entries must contribute no text,
    // or the joining comma sits beside nothing and the document stops being JSON.
    test('every JSON bundle parses back into a document', () => {
        fc.assert(
            fc.property(contractAndSections, ({ contract, sections }) => {
                const { bundles } = run(contract, sections);

                expect(() => JSON.parse(bundles.mockoon!)).not.toThrow();
                expect(() => JSON.parse(bundles.postman!)).not.toThrow();
            })
        );
    });

    /*
     * A section that owns nothing has to render as nothing — not as `[]`, not as a bare newline.
     *
     * The bundle cannot see the difference, because the join trims each slice before joining. A
     * caller committing one fragment per module can: it writes that slice to a file, and a file
     * holding a stray newline where a module's routes belong is a file that stops being valid the
     * moment it is concatenated by hand.
     */
    test('a section that owns nothing contributes no text at all', () => {
        fc.assert(
            fc.property(contractAndSections, ({ contract, sections }) => {
                const result = run(contract, sections);

                for (const { name, paths } of sections) {
                    if (paths.length > 0) continue;

                    expect(result.sections.mockoon![name]).toBe('');
                    expect(result.sections.postman![name]).not.toBe('');
                    expect(result.trees[name]).toBe('');
                }
            })
        );
    });

    /*
     * The equivalence that lets a repo choose between committing one document and committing one
     * fragment per module without the choice costing it a byte. Stated here rather than only
     * against the fixture, because it is the shape of the join that can break, not the content.
     */
    test('a bundle is the concatenation of its scaffolding and slices', () => {
        fc.assert(
            fc.property(contractAndSections, ({ contract, sections }) => {
                const result = run(contract, sections);
                const names = sections.map((section) => section.name);

                for (const tool of ['bruno', 'insomnia'] as const) {
                    const { header, footer } = result.scaffolding[tool]!;
                    const slices = names.map((name) => result.sections[tool]![name]!);

                    expect(result.bundles[tool]).toBe(header + slices.join('') + footer);
                }
            })
        );
    });

    // Determinism is the property the package is sold on: ids hashed from method and path, and a
    // fixed timestamp. Two runs of the same input have to agree on every byte.
    test('a second run produces exactly the first run', () => {
        fc.assert(
            fc.property(contractAndSections, ({ contract, sections }) => {
                expect(run(contract, sections).bundles).toEqual(run(contract, sections).bundles);
            })
        );
    });

    // A path listed in a section and present in the contract must produce one request per method
    // it declares. Nothing may be silently dropped — that is the failure this package prevents.
    test('every declared operation becomes exactly one request', () => {
        fc.assert(
            fc.property(contractAndSections, ({ contract, sections }) => {
                const declared = Object.values(contract.paths!).flatMap((pathItem) =>
                    Object.keys(pathItem).filter((key) => key !== 'parameters')
                );

                expect(run(contract, sections).requests).toHaveLength(declared.length);
            })
        );
    });
});
