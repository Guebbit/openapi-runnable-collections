/**
 * @file The whole run, asserted the way a user experiences it.
 *
 * Three questions, and they are the three that matter:
 *
 *   1. Does every bundle PARSE — is it a document the tool would actually import?
 *   2. Is a bundle exactly the concatenation of its slices? That equivalence is what lets a repo
 *      choose between committing three documents and committing one fragment per module without
 *      the choice affecting a single byte of output.
 *   3. Is a second run identical to the first? Determinism is the property this package is sold
 *      on, and it is the one nothing else in the ecosystem offers.
 */

import { parse as parseYaml } from 'yaml';
import { generateCollections, COLLECTION_TOOLS } from '../../src/index';
import { fixtureOptions, fixtureSections, SEED_EMAIL, SEED_PRODUCT_ID } from '../support/fixture';
import type { CollectionTool } from '../../src/types';

/**
 * A fresh run over the fixture, generated inside each test rather than once at module load.
 *
 * Stryker's `perTest` coverage attributes execution to the test that caused it. Work done while
 * the module is being COLLECTED belongs to no test, so Stryker concludes these tests cover
 * nothing and never runs them against a mutant — the whole file goes silent while still reporting
 * green. Generation costs under a millisecond; the visibility is worth far more.
 *
 * @returns everything `generateCollections` produces
 */
const generated = () => generateCollections(fixtureOptions());

describe('generateCollections — output shape', () => {
    it('emits all four tools by default', () => {
        expect(Object.keys(generated().bundles).toSorted()).toEqual(
            [...COLLECTION_TOOLS].toSorted()
        );
    });

    it('emits one slice per section per tool', () => {
        for (const tool of COLLECTION_TOOLS)
            expect(Object.keys(generated().sections[tool]!)).toEqual(
                fixtureSections.map((section) => section.name)
            );
    });

    it('emits a Mockoon ordering tree per section, and only for Mockoon', () => {
        expect(Object.keys(generated().trees)).toEqual(fixtureSections.map((s) => s.name));
    });

    it('returns the tool-neutral model alongside the rendered output', () => {
        expect(generated().requests.length).toBeGreaterThan(0);
        expect(generated().requests.filter((request) => request.probe)).toHaveLength(2);
    });

    it('honours a narrowed target list', () => {
        const narrowed = generateCollections({ ...fixtureOptions(), targets: ['postman'] });

        expect(Object.keys(narrowed.bundles)).toEqual(['postman']);
        expect(narrowed.sections.bruno).toBeUndefined();
        expect(narrowed.scaffolding.mockoon).toBeUndefined();
    });
});

describe('generateCollections — every bundle is importable', () => {
    it('produces a Bruno document that parses', () => {
        const document = parseYaml(generated().bundles.bruno!);

        expect(document.opencollection).toBe('1.0.0');
        expect(document.info.name).toBe('Fixture API');
        expect(document.items.map((folder: any) => folder.info.name)).toEqual([
            'Products',
            'Cart',
            'Account & Auth'
        ]);
        expect(document.bundled).toBe(true);
    });

    it('produces an Insomnia document that parses', () => {
        const document = parseYaml(generated().bundles.insomnia!);

        expect(document.type).toBe('collection.insomnia.rest/5.0');
        expect(document.collection.map((folder: any) => folder.name)).toEqual([
            'Products',
            'Cart',
            'Account & Auth'
        ]);
        expect(document.environments.data.token).toBe('');
    });

    it('produces a Mockoon document that parses', () => {
        const document = JSON.parse(generated().bundles.mockoon!);

        // Six contract operations, no probes.
        expect(document.routes).toHaveLength(6);
        expect(document.rootChildren).toHaveLength(6);
        expect(document.rootChildren.map((child: any) => child.uuid)).toEqual(
            document.routes.map((route: any) => route.uuid)
        );
    });

    it('produces a Postman document that parses', () => {
        const document = JSON.parse(generated().bundles.postman!);

        expect(document.info.schema).toContain('v2.1.0');
        expect(document.item.map((folder: any) => folder.name)).toEqual([
            'Products',
            'Cart',
            'Account & Auth'
        ]);
    });
});

describe('generateCollections — a bundle is exactly its slices', () => {
    /** The section names, in document order — the order the slices have to be reassembled in. */
    const sectionNames = fixtureSections.map((section) => section.name);

    /**
     * The same law the bundler applies: trim, drop empties, comma between and none after.
     *
     * Restated here rather than imported, so this asserts what the rule IS rather than that the
     * implementation agrees with itself.
     *
     * @param parts - the slices, in document order
     * @returns them joined as the entries of one JSON array
     */
    const joinEntries = (parts: string[]) => {
        const present = parts.map((p) => p.trimEnd()).filter((p) => p.length > 0);
        return present.length === 0 ? '' : present.join(',\n') + '\n';
    };

    it.each(['bruno', 'insomnia'] as const)('%s concatenates verbatim', (tool: CollectionTool) => {
        const scaffolding = generated().scaffolding[tool]!;
        const slices = sectionNames.map((name) => generated().sections[tool]![name]!);

        expect(generated().bundles[tool]).toBe(
            scaffolding.header + slices.join('') + scaffolding.footer
        );
    });

    it('mockoon joins its two JSON lists with the separator the format needs', () => {
        const scaffolding = generated().scaffolding.mockoon!;
        const routes = sectionNames.map((name) => generated().sections.mockoon![name]!);
        const trees = sectionNames.map((name) => generated().trees[name]!);

        expect(generated().bundles.mockoon).toBe(
            scaffolding.header +
                joinEntries(routes) +
                scaffolding.treeHeader +
                joinEntries(trees) +
                scaffolding.footer
        );
    });

    it('postman joins its folder list the same way', () => {
        const scaffolding = generated().scaffolding.postman!;
        const slices = sectionNames.map((name) => generated().sections.postman![name]!);

        expect(generated().bundles.postman).toBe(
            scaffolding.header + joinEntries(slices) + scaffolding.footer
        );
    });
});

describe('generateCollections — determinism', () => {
    it('produces byte-identical output on a second run', () => {
        const again = generateCollections(fixtureOptions());

        for (const tool of COLLECTION_TOOLS)
            expect(again.bundles[tool]).toBe(generated().bundles[tool]);
    });

    it('changes output when the contract changes, and only then', () => {
        const options = fixtureOptions();
        const renamed = generateCollections({
            ...options,
            spec: {
                ...options.spec,
                paths: {
                    ...options.spec.paths,
                    '/products': {
                        ...options.spec.paths!['/products'],
                        get: { ...options.spec.paths!['/products']!.get, summary: 'Browse' }
                    }
                }
            }
        });

        expect(renamed.bundles.bruno).not.toBe(generated().bundles.bruno);
        expect(renamed.bundles.bruno).toContain('Browse');
    });

    it('writes no wall-clock timestamp anywhere', () => {
        const thisYear = String(new Date().getUTCFullYear());
        const stamped = generateCollections({ ...fixtureOptions(), generatedAt: 1_234_567_890 });

        expect(stamped.bundles.insomnia).toContain('1234567890');
        expect(generated().bundles.insomnia).not.toContain(`created: ${thisYear}`);
    });
});

describe('generateCollections — the values are runnable', () => {
    it('asks for a product that exists rather than an empty string', () => {
        expect(generated().bundles.bruno).toContain(`/products/${SEED_PRODUCT_ID}`);
        expect(generated().bundles.bruno).not.toContain('/products/{id}');
    });

    it('sends credentials that work rather than a schema placeholder', () => {
        const login = generated().requests.find((request) => request.template === '/account/login');
        expect(login!.body).toMatchObject({ email: SEED_EMAIL });
    });

    it('carries probes into the client tools and not into the mock server', () => {
        expect(generated().bundles.bruno).toContain('Probe: a quantity the schema forbids');
        expect(generated().bundles.insomnia).toContain('Probe: a quantity the schema forbids');
        expect(generated().bundles.postman).toContain('Probe: a quantity the schema forbids');
        expect(generated().bundles.mockoon).not.toContain('Probe: a quantity the schema forbids');
    });

    it('resolves probe tokens rather than shipping the placeholder', () => {
        expect(generated().bundles.bruno).not.toContain('{{seedProductId}}');
    });
});

describe('generateCollections — failure', () => {
    it('rejects probes aimed at a section that does not exist', () => {
        expect(() =>
            generateCollections({
                ...fixtureOptions(),
                probes: { nosuchmodule: [{ name: 'x', why: 'y', method: 'GET', path: '/x' }] }
            })
        ).toThrow(/sections that do not exist: nosuchmodule/);
    });

    // The message has to name what IS known, or the reader is left guessing at a typo.
    it('lists the sections that do exist alongside the ones that do not', () => {
        expect(() =>
            generateCollections({ ...fixtureOptions(), probes: { nosuchmodule: [] } })
        ).toThrow(/Known sections: products, cart, account/);
    });

    it('says so plainly when there are no sections at all to name', () => {
        expect(() =>
            generateCollections({
                ...fixtureOptions(),
                sections: [],
                probes: { anything: [{ name: 'x', why: 'y', method: 'GET', path: '/x' }] }
            })
        ).toThrow(/Known sections: \(none\)/);
    });

    it('rejects a section listing a path the contract does not declare', () => {
        expect(() =>
            generateCollections({
                ...fixtureOptions(),
                sections: [{ name: 'ghost', paths: ['/nope'] }],
                probes: {}
            })
        ).toThrow(/not in the contract/);
    });
});

describe('generateCollections — a section with no requests', () => {
    /**
     * The fixture plus one section owning no paths at all.
     *
     * Lazy for the same reason as `generated()` above: describe-body work belongs to no test, and
     * Stryker's per-test coverage would conclude this block covers nothing.
     *
     * @returns the run, whose slices include one that is empty
     */
    const empty = () =>
        generateCollections({
            ...fixtureOptions(),
            sections: [...fixtureSections, { name: 'empty', paths: [] }],
            probes: {}
        });

    /*
     * Nothing between the scaffolding when EVERY slice is empty — not a stray newline.
     *
     * The join drops empty slices before inserting commas, and the case where it drops all of them
     * has to produce no text at all. A blank line here parses fine as JSON, which is exactly why
     * nothing else in the suite would notice it.
     */
    it('writes no text at all when no section contributes an entry', () => {
        const nothing = generateCollections({
            ...fixtureOptions(),
            sections: [{ name: 'a', paths: [] }],
            probes: {}
        });
        const { header, treeHeader, footer } = nothing.scaffolding.mockoon!;

        expect(nothing.bundles.mockoon).toBe(header + treeHeader + footer);
        expect(nothing.bundles.postman).toBe(
            nothing.scaffolding.postman!.header +
                nothing.sections.postman!.a +
                nothing.scaffolding.postman!.footer
        );
    });

    it('still parses every bundle', () => {
        expect(() => parseYaml(empty().bundles.bruno!)).not.toThrow();
        expect(() => JSON.parse(empty().bundles.mockoon!)).not.toThrow();
        expect(() => JSON.parse(empty().bundles.postman!)).not.toThrow();
    });

    it('leaves an empty folder rather than dropping the section', () => {
        const document = parseYaml(empty().bundles.bruno!);
        const folder = document.items.find((item: any) => item.info.name === 'Empty');

        expect(folder.items).toEqual([]);
    });
});

describe('generateCollections — a collection with no mockable routes at all', () => {
    /*
     * Every request is a probe, so Mockoon's routes list is empty from end to end. The join has to
     * produce nothing rather than a lone comma, or the document does not parse — which is the one
     * way an empty section can break a JSON tool but not a YAML one.
     */
    const probesOnly = generateCollections({
        spec: { paths: {} },
        sections: [{ name: 'checks', paths: [] }],
        probes: {
            checks: [{ name: 'Probe: anything', why: 'Because', method: 'GET', path: '/ping' }]
        },
        collection: { name: 'Probes Only' }
    });

    it('still produces a Mockoon document that parses, with no routes', () => {
        const document = JSON.parse(probesOnly.bundles.mockoon!);

        expect(document.routes).toEqual([]);
        expect(document.rootChildren).toEqual([]);
    });

    it('still carries the probe into the client tools', () => {
        expect(probesOnly.bundles.bruno).toContain('Probe: anything');
        expect(probesOnly.bundles.postman).toContain('Probe: anything');
    });
});
