/**
 * @file Reading the contract: loading it, recognising a method, following a `$ref`, grouping by tag.
 *
 * `dereference` gets the densest cases. It is the one function here that can fail on a document
 * which parses perfectly — an alias chain, a pointer into nothing, a schema that refers to itself —
 * and every one of those failures has to name the pointer rather than surface as a stack overflow
 * or a request with `undefined` in it.
 */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dereference, isMethod, loadSpec, sectionsFromTags } from '../../src/spec';
import type { Contract } from '../../src/types';

describe('loadSpec', () => {
    const scratch = mkdtempSync(path.join(tmpdir(), 'orc-spec-'));

    it('parses a YAML document', () => {
        const file = path.join(scratch, 'openapi.yaml');
        writeFileSync(file, 'paths:\n  /health:\n    get:\n      summary: Health\n');

        expect(loadSpec(file).paths!['/health']).toEqual({ get: { summary: 'Health' } });
    });

    it('parses a JSON document, YAML being a superset of it', () => {
        const file = path.join(scratch, 'openapi.json');
        writeFileSync(file, JSON.stringify({ paths: { '/health': { get: {} } } }));

        expect(loadSpec(file).paths!['/health']).toEqual({ get: {} });
    });
});

describe('isMethod', () => {
    it('accepts the five methods a collection sends', () => {
        for (const method of ['get', 'post', 'put', 'patch', 'delete'])
            expect(isMethod(method)).toBe(true);
    });

    it('rejects the sibling keys that live beside them in a path item', () => {
        for (const key of ['parameters', 'summary', 'servers', 'GET', 'options', 'head'])
            expect(isMethod(key)).toBe(false);
    });
});

describe('dereference', () => {
    const contract: Contract = {
        paths: {},
        components: {
            schemas: {
                Product: { type: 'object' },
                Alias: { $ref: '#/components/schemas/Product' }
            },
            parameters: { Page: { name: 'page', in: 'query' } }
        }
    };

    it('returns a node that has no $ref untouched', () => {
        const node = { type: 'string' };
        expect(dereference(contract, node)).toBe(node);
    });

    it('follows a pointer into components', () => {
        expect(dereference(contract, { $ref: '#/components/schemas/Product' })).toEqual({
            type: 'object'
        });
    });

    it('follows an alias to an alias', () => {
        expect(dereference(contract, { $ref: '#/components/schemas/Alias' })).toEqual({
            type: 'object'
        });
    });

    it('resolves a parameter as readily as a schema', () => {
        expect(dereference(contract, { $ref: '#/components/parameters/Page' })).toEqual({
            name: 'page',
            in: 'query'
        });
    });

    // RFC 6901: a `/` inside a key is written `~1` and a literal `~` is written `~0`. A schema
    // named after a media type — `application/json` — is the case that meets this in the wild.
    it('decodes the escapes a JSON Pointer segment may carry', () => {
        const escaped: Contract = {
            paths: {},
            components: { schemas: { 'application/json': { type: 'object' } } }
        };

        expect(dereference(escaped, { $ref: '#/components/schemas/application~1json' })).toEqual({
            type: 'object'
        });
    });

    /*
     * A typo in a `$ref` is the most common way a hand-edited spec breaks, and the failure it used
     * to produce — "Cannot read properties of undefined" from somewhere deep in a traversal — named
     * neither the pointer nor the file. These three say which pointer, which is the whole job.
     */
    it('names the pointer when it resolves to nothing', () => {
        expect(() => dereference(contract, { $ref: '#/components/schemas/Missing' })).toThrow(
            '#/components/schemas/Missing'
        );
    });

    it('decodes a literal tilde as well as a slash', () => {
        const escaped: Contract = {
            paths: {},
            components: { schemas: { 'a~b': { type: 'object' } } }
        };

        expect(dereference(escaped, { $ref: '#/components/schemas/a~0b' })).toEqual({
            type: 'object'
        });
    });

    // Indexing into null is a TypeError, not an error anyone can act on. The guard is what turns
    // it into a sentence naming the pointer.
    it('names the pointer when it runs through a null', () => {
        const holed = { paths: {}, components: { schemas: { Nil: null } } } as unknown as Contract;

        expect(() => dereference(holed, { $ref: '#/components/schemas/Nil/deeper' })).toThrow(
            'points nowhere'
        );
    });

    it('names the pointer when it runs off the end of a scalar', () => {
        expect(() =>
            dereference(contract, { $ref: '#/components/schemas/Product/type/nope' })
        ).toThrow('points nowhere');
    });

    it('reports a cycle rather than exhausting the stack', () => {
        const circular: Contract = {
            paths: {},
            components: {
                schemas: {
                    Loop: { $ref: '#/components/schemas/Knot' },
                    Knot: { $ref: '#/components/schemas/Loop' }
                }
            }
        };

        expect(() => dereference(circular, { $ref: '#/components/schemas/Loop' })).toThrow(
            'resolves to itself'
        );
    });
});

describe('sectionsFromTags', () => {
    const contract: Contract = {
        paths: {
            '/products': { get: { tags: ['Products'] }, post: { tags: ['Products'] } },
            '/cart': { get: { tags: ['Cart'] } },
            '/health': { get: {} },
            '/orders': { get: { tags: ['Orders', 'Admin'] } }
        }
    };

    it('groups paths under each tag they declare', () => {
        const sections = sectionsFromTags(contract);
        const byName = Object.fromEntries(sections.map((s) => [s.name, s.paths]));

        expect(byName.Products).toEqual(['/products']);
        expect(byName.Cart).toEqual(['/cart']);
    });

    it('lists a path under EVERY tag it carries', () => {
        const byName = Object.fromEntries(sectionsFromTags(contract).map((s) => [s.name, s.paths]));

        expect(byName.Orders).toEqual(['/orders']);
        expect(byName.Admin).toEqual(['/orders']);
    });

    it('files an untagged operation rather than dropping it', () => {
        const byName = Object.fromEntries(sectionsFromTags(contract).map((s) => [s.name, s.paths]));

        expect(byName.untagged).toEqual(['/health']);
    });

    it('honours the requested order, then appends the rest alphabetically', () => {
        const names = sectionsFromTags(contract, ['Cart', 'Products']).map((s) => s.name);

        expect(names.slice(0, 2)).toEqual(['Cart', 'Products']);
        expect(names.slice(2)).toEqual(['Admin', 'Orders', 'untagged']);
    });

    it('ignores a requested tag no operation declares', () => {
        const names = sectionsFromTags(contract, ['Nonexistent', 'Cart']).map((s) => s.name);
        expect(names).not.toContain('Nonexistent');
        expect(names[0]).toBe('Cart');
    });

    it('counts a path once per tag even when several methods repeat it', () => {
        // `/products` declares Products on both GET and POST; it must appear once, not twice.
        const products = sectionsFromTags(contract).find((s) => s.name === 'Products');
        expect(products?.paths).toEqual(['/products']);
    });

    it('accumulates every path that shares a tag, in declaration order', () => {
        const shared: Contract = {
            paths: {
                '/products': { get: { tags: ['Catalogue'] } },
                '/categories': { get: { tags: ['Catalogue'] } },
                '/brands': { get: { tags: ['Catalogue'] } }
            }
        };

        expect(sectionsFromTags(shared)[0]!.paths).toEqual(['/products', '/categories', '/brands']);
    });

    it('yields no sections for a document that declares no paths at all', () => {
        expect(sectionsFromTags({})).toEqual([]);
    });
});
