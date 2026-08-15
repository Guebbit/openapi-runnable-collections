/**
 * @file Each dialect's own decisions — the things one emitter does that the others deliberately do not.
 *
 * Shape assertions that are true of all four live in the integration suite, which parses the
 * finished bundles. What is here is per-tool: Mockoon dropping probes, Postman splitting a URL,
 * Insomnia declaring a disabled auth block, Bruno rendering declared responses as examples.
 */

import { parse as parseYaml } from 'yaml';
import { brunoFooter, brunoHeader, brunoSection } from '../../src/emitters/bruno';
import {
    insomniaFooter,
    insomniaHeader,
    insomniaSection,
    INSOMNIA_SECTION_STRIDE
} from '../../src/emitters/insomnia';
import {
    mockoonEndpoint,
    mockoonFooter,
    mockoonHeader,
    mockoonRoutable,
    mockoonSection,
    mockoonTree,
    mockoonTreeHeader
} from '../../src/emitters/mockoon';
import { postmanFooter, postmanHeader, postmanSection } from '../../src/emitters/postman';
import { DEFAULT_GENERATED_AT } from '../../src/stable';
import type { EmitterContext } from '../../src/emitters/shared';
import type { CollectionRequest, Section } from '../../src/types';

const context: EmitterContext = {
    contract: { paths: {}, servers: [{ url: 'http://localhost:3000', description: 'Local' }] },
    info: { name: 'Fixture API' },
    generatedAt: DEFAULT_GENERATED_AT
};

const section: Section = { name: 'cart', paths: [] };

const contractRequest: CollectionRequest = {
    section: 'cart',
    method: 'POST',
    template: '/cart/{id}',
    resolvedPath: '/cart/abc',
    query: '?dryRun=true',
    name: 'Add to cart',
    description: 'Adds a line',
    tags: ['Cart'],
    secured: true,
    body: { productId: 'p1', quantity: 2 },
    responses: [
        { status: 200, label: 'Added', body: { success: true } },
        { status: 401, label: 'Unauthorized', body: null }
    ]
};

const openRequest: CollectionRequest = {
    ...contractRequest,
    method: 'GET',
    template: '/cart',
    resolvedPath: '/cart',
    query: '',
    name: 'Get cart',
    secured: false,
    body: undefined,
    responses: []
};

const probeRequest: CollectionRequest = {
    ...openRequest,
    name: 'Probe: no token',
    tags: ['Probe'],
    headers: { 'X-Debug': 'probe' },
    probe: true
};

/* ── Bruno ──────────────────────────────────────────────────────────────────────────────────── */

describe('bruno', () => {
    /**
     * The rendered section, parsed back — rendered inside each test, not in the describe body.
     *
     * Stryker's `perTest` coverage attributes execution to the test that caused it. Work done
     * while the file is being COLLECTED belongs to no test, so Stryker concludes this block covers
     * nothing and never runs it against a mutant — the tests go silent while still reporting
     * green. Rendering one section costs nothing; the visibility is worth far more.
     *
     * @returns the slice's YAML, parsed into the one-folder list it declares
     */
    const parsed = () => parseYaml(brunoSection(section, [contractRequest, probeRequest], 3));

    /** @returns the folder itself, which is all any case below looks at */
    const folder = () => parsed()[0];

    it('wraps the section in a numbered folder', () => {
        expect(folder().info).toMatchObject({ name: 'Cart', type: 'folder', seq: 3 });
    });

    it('inherits auth at folder level rather than repeating it', () => {
        expect(folder().request).toEqual({ auth: 'inherit' });
    });

    it('numbers requests from one within the folder', () => {
        expect(folder().items.map((item: any) => item.info.seq)).toEqual([1, 2]);
    });

    it('builds the URL from the collection variable', () => {
        expect(folder().items[0].http.url).toBe('{{baseUrl}}/cart/abc?dryRun=true');
    });

    it('renders each declared response as an example', () => {
        expect(folder().items[0].examples.map((e: any) => e.name)).toEqual([
            '200 Response',
            '401 Response'
        ]);
        expect(folder().items[0].examples[0].response.statusText).toBe('OK');
    });

    it('omits the body of a response that declares none', () => {
        expect(folder().items[0].examples[1].response.body).toBeUndefined();
    });

    it('gives a request with no responses no examples key at all', () => {
        expect(folder().items[1].examples).toBeUndefined();
    });

    it('attaches bearer auth only where the request is secured', () => {
        expect(folder().items[0].http.auth).toEqual({ type: 'bearer', token: '{{token}}' });
        expect(folder().items[1].http.auth).toBeUndefined();
    });

    it('carries a probe declared headers', () => {
        expect(folder().items[1].http.headers).toEqual([{ name: 'X-Debug', value: 'probe' }]);
    });

    it('keeps the probe, unlike the mock server', () => {
        expect(folder().items).toHaveLength(2);
    });

    it('opens an empty items list in the header for the sections to fill', () => {
        expect(brunoHeader(context).endsWith('items:\n')).toBe(true);
    });

    it('declares one environment per server', () => {
        const header = parseYaml(brunoHeader(context) + '  []');
        expect(header.config.environments).toEqual([
            { name: 'Local', variables: [{ name: 'baseUrl', value: 'http://localhost:3000' }] }
        ]);
    });

    it('closes the document', () => {
        expect(brunoFooter()).toBe('bundled: true\n');
    });

    it('omits the tags key for a request that carries none', () => {
        const untagged = { ...contractRequest, tags: [] };
        const folder = parseYaml(brunoSection(section, [untagged], 1))[0];

        expect(folder.items[0].info.tags).toBeUndefined();
    });

    it('leaves statusText empty for a code with no standard reason phrase', () => {
        const odd = {
            ...contractRequest,
            responses: [{ status: 599, label: 'Vendor specific', body: null }]
        };
        const folder = parseYaml(brunoSection(section, [odd], 1))[0];

        expect(folder.items[0].examples[0].response.statusText).toBe('');
    });
});

describe('YAML is never folded', () => {
    /*
     * `lineWidth: 0` on every stringify call. Without it the yaml library wraps at 80 columns and
     * folds a long scalar across lines — which is still valid YAML, but a URL or a JSON body that
     * arrives back with a newline in the middle of it is not the value that went in, and the
     * damage only shows when someone imports the collection and sends the request.
     */
    it('keeps a long url on one line in every YAML emitter', () => {
        const long: CollectionRequest = {
            ...contractRequest,
            resolvedPath: `/${'segment/'.repeat(20)}end`,
            query: '?filter=' + 'x'.repeat(120)
        };

        for (const rendered of [
            brunoSection(section, [long], 1),
            insomniaSection(section, [long], 0, DEFAULT_GENERATED_AT)
        ]) {
            const urlLine = rendered.split('\n').find((line) => line.includes('segment/'))!;

            expect(urlLine).toContain('filter=' + 'x'.repeat(120));
        }
    });
});

/* ── Insomnia ───────────────────────────────────────────────────────────────────────────────── */

describe('insomnia', () => {
    /**
     * Lazy for the same reason as the Bruno block above.
     *
     * @returns the slice's YAML, parsed into the one-folder list it declares
     */
    const parsed = () =>
        parseYaml(
            insomniaSection(section, [contractRequest, openRequest], 2000, DEFAULT_GENERATED_AT)
        );

    /** @returns the folder itself, which is all any case below looks at */
    const folder = () => parsed()[0];

    it('names the folder and gives it a derived id', () => {
        expect(folder().name).toBe('Cart');
        expect(folder().meta.id).toMatch(/^fld_[0-9a-f]{32}$/);
    });

    it('spaces sort keys within the section so a later insert still lands inside it', () => {
        expect(folder().children.map((child: any) => child.meta.sortKey)).toEqual([2001, 2002]);
        expect(INSOMNIA_SECTION_STRIDE).toBe(1000);
    });

    it('uses Insomnia own template syntax for the base URL', () => {
        expect(folder().children[0].url).toBe('{{ _.baseURL }}/cart/abc?dryRun=true');
    });

    it('sends a Content-Type only when there is a body', () => {
        expect(folder().children[0].headers).toContainEqual({
            name: 'Content-Type',
            value: 'application/json'
        });
        expect(folder().children[1].headers).not.toContainEqual({
            name: 'Content-Type',
            value: 'application/json'
        });
    });

    it('always sends Accept', () => {
        for (const child of folder().children)
            expect(child.headers).toContainEqual({ name: 'Accept', value: 'application/json' });
    });

    it('declares a DISABLED bearer block on an open endpoint rather than omitting it', () => {
        expect(folder().children[1].authentication).toEqual({
            type: 'bearer',
            disabled: true,
            token: ''
        });
    });

    it('ships an empty token in the base environment', () => {
        const footer = parseYaml(insomniaFooter(context));
        expect(footer.environments.data).toEqual({
            baseURL: 'http://localhost:3000',
            token: ''
        });
    });

    it('declares the v5 format the tool actually reads', () => {
        expect(insomniaHeader(context)).toContain('type: collection.insomnia.rest/5.0');
    });
});

/* ── Mockoon ────────────────────────────────────────────────────────────────────────────────── */

describe('mockoon', () => {
    it('rewrites a path template into its own placeholder syntax', () => {
        expect(mockoonEndpoint('/products/{id}')).toBe('products/:id');
        expect(mockoonEndpoint('/a/{b}/c/{d}')).toBe('a/:b/c/:d');
        expect(mockoonEndpoint('/health')).toBe('health');
    });

    it('drops probes — a mock server answers requests, it does not send them', () => {
        expect(mockoonRoutable([contractRequest, probeRequest])).toEqual([contractRequest]);
    });

    it('keeps a contract operation that declares no responses', () => {
        // Flagged rather than inferred: an undocumented endpoint is still an endpoint.
        expect(mockoonRoutable([openRequest])).toEqual([openRequest]);
    });

    /**
     * Lazy for the same reason as the Bruno block above.
     *
     * Bracketed by hand: a section is a run of array ENTRIES, so it only parses inside the array
     * the header would have opened.
     *
     * @returns the section's routes
     */
    const routes = () => JSON.parse(`[${mockoonSection([contractRequest, probeRequest])}]`);

    it('emits one route per contract request and none per probe', () => {
        expect(routes()).toHaveLength(1);
    });

    it('lower-cases the method and strips the leading slash', () => {
        expect(routes()[0]).toMatchObject({ method: 'post', endpoint: 'cart/:id' });
    });

    it('serves the first declared response by default', () => {
        expect(routes()[0].responses.map((r: any) => r.default)).toEqual([true, false]);
    });

    it('renders a null body as an empty string, which is what Mockoon serves', () => {
        expect(routes()[0].responses[1].body).toBe('');
    });

    it('orders the tree by the same routes, referencing the same uuids', () => {
        const tree = JSON.parse(`[${mockoonTree([contractRequest, probeRequest])}]`);

        expect(tree).toEqual([{ type: 'route', uuid: routes()[0].uuid }]);
    });

    it('reassembles into one valid document', () => {
        const document = JSON.parse(
            mockoonHeader(context) +
                mockoonSection([contractRequest]) +
                mockoonTreeHeader() +
                mockoonTree([contractRequest]) +
                mockoonFooter()
        );

        expect(document.name).toBe('Fixture API');
        expect(document.port).toBe(3001);
        expect(document.routes).toHaveLength(1);
        expect(document.rootChildren).toHaveLength(1);
        expect(document.cors).toBe(true);
    });

    it('honours a caller port and migration', () => {
        const custom = mockoonHeader({
            ...context,
            info: { name: 'API', mockoon: { port: 4444, migration: 40 } }
        });

        expect(custom).toContain('"port": 4444');
        expect(custom).toContain('"lastMigration": 40');
    });
});

/* ── Postman ────────────────────────────────────────────────────────────────────────────────── */

describe('postman', () => {
    /**
     * Lazy for the same reason as the Bruno block above.
     *
     * @returns header, section and footer parsed as the one document they concatenate into
     */
    const document = () =>
        JSON.parse(
            postmanHeader(context) +
                postmanSection(section, [contractRequest, probeRequest]) +
                postmanFooter(context)
        );

    /** @returns the section's folder, which is all any case below looks at */
    const folder = () => document().item[0];

    it('declares the v2.1 schema Postman reads', () => {
        expect(document().info.schema).toContain('v2.1.0');
    });

    it('groups requests in a named folder', () => {
        expect(folder().name).toBe('Cart');
        expect(folder().item).toHaveLength(2);
    });

    it('keeps probes, unlike the mock server', () => {
        expect(folder().item[1].name).toBe('Probe: no token');
    });

    it('splits the URL into the parts Postman actually reads', () => {
        expect(folder().item[0].request.url).toEqual({
            raw: '{{baseUrl}}/cart/abc?dryRun=true',
            host: ['{{baseUrl}}'],
            path: ['cart', 'abc'],
            query: [{ key: 'dryRun', value: 'true' }]
        });
    });

    it('omits the query key entirely when there is none', () => {
        expect(folder().item[1].request.url.query).toBeUndefined();
    });

    it('sends a raw JSON body with the language declared', () => {
        expect(folder().item[0].request.body).toEqual({
            mode: 'raw',
            raw: JSON.stringify({ productId: 'p1', quantity: 2 }, undefined, 2),
            options: { raw: { language: 'json' } }
        });
    });

    it('attaches bearer auth only where the request is secured', () => {
        expect(folder().item[0].request.auth.type).toBe('bearer');
        expect(folder().item[1].request.auth).toBeUndefined();
    });

    it('records each declared response as a saved example', () => {
        expect(folder().item[0].response.map((r: any) => r.code)).toEqual([200, 401]);
        expect(folder().item[0].response[0].status).toBe('OK');
    });

    it('declares the collection variables, with an empty token', () => {
        expect(document().variable).toEqual([
            { key: 'baseUrl', value: 'http://localhost:3000' },
            { key: 'token', value: '' }
        ]);
    });

    it('handles a valueless query flag rather than splitting it into undefined', () => {
        const flagged = { ...contractRequest, query: '?debug' };
        const folder = JSON.parse(`[${postmanSection(section, [flagged])}]`)[0];

        expect(folder.item[0].request.url.query).toEqual([{ key: 'debug', value: '' }]);
    });

    it('falls back to the response label when a code has no reason phrase', () => {
        const odd = {
            ...contractRequest,
            responses: [{ status: 599, label: 'Vendor specific', body: null }]
        };
        const folder = JSON.parse(`[${postmanSection(section, [odd])}]`)[0];

        expect(folder.item[0].response[0].status).toBe('Vendor specific');
        expect(folder.item[0].response[0].body).toBe('');
    });
});
