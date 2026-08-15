/**
 * @file The value resolver — the part of this package that no other converter has.
 *
 * The assertions below are ordered the way the lookup is, because the ORDER is the design: a
 * schema's own example beats a seeded entity, an entity beats a property name, a property name
 * beats a format, and a format beats the type's placeholder. Every one of those precedences is a
 * decision someone could reasonably reverse, so every one gets its own case.
 */

import {
    DEFAULT_FORMATS,
    defaultEnvelope,
    exampleFor,
    resolverFrom,
    asText,
    scalarFor
} from '../../src/values';
import type { Contract, Schema } from '../../src/types';

const emptyContract: Contract = { paths: {} };
const bare = resolverFrom();

describe('DEFAULT_FORMATS', () => {
    it('resolves date-time to a FIXED instant, never a clock reading', () => {
        expect(DEFAULT_FORMATS['date-time']).toBe('2026-01-01T00:00:00.000Z');
    });

    it('resolves uri to the reserved example domain', () => {
        expect(DEFAULT_FORMATS.uri).toBe('https://example.com');
    });

    it('declares nothing for email or password', () => {
        // A working credential is the caller's dataset. Inventing one produces a login that fails,
        // which is worse than an obvious placeholder.
        expect(DEFAULT_FORMATS.email).toBeUndefined();
        expect(DEFAULT_FORMATS.password).toBeUndefined();
    });
});

describe('resolverFrom', () => {
    it('defaults every source to empty', () => {
        expect(bare.byProperty).toEqual({});
        expect(bare.byEntity).toEqual({});
        expect(bare.byOperation).toEqual({});
        expect(bare.tokens).toEqual({});
        // Left undeclared rather than stubbed with a function that always misses.
        expect(bare.pathParam).toBeUndefined();
    });

    it("merges the caller's formats OVER the defaults rather than replacing them", () => {
        const resolver = resolverFrom({ byFormat: { email: 'seed@example.com' } });

        expect(resolver.byFormat.email).toBe('seed@example.com');
        expect(resolver.byFormat['date-time']).toBe(DEFAULT_FORMATS['date-time']);
    });

    it('lets a caller override a default format', () => {
        const resolver = resolverFrom({ byFormat: { uri: 'https://seeded.test' } });
        expect(resolver.byFormat.uri).toBe('https://seeded.test');
    });
});

describe('asText', () => {
    /*
     * What a resolved value looks like once it is inside a URL. The object case is the one that
     * matters: a caller handing back a record for a path parameter used to produce the literal
     * `[object Object]` in the path, which names nothing and reads like a bug in the generator.
     */
    it.each([
        ['65dc8a99604c307b702b5ccc', '65dc8a99604c307b702b5ccc'],
        [42, '42'],
        [true, 'true'],
        [null, 'null']
    ])('renders the scalar %p verbatim', (value, expected) => {
        expect(asText(value)).toBe(expected);
    });

    it('renders an object or an array as JSON rather than [object Object]', () => {
        expect(asText({ id: 1 })).toBe('{"id":1}');
        expect(asText([1, 2])).toBe('[1,2]');
    });
});

describe('scalarFor', () => {
    it('prefers the first enum member to anything the type would give', () => {
        expect(scalarFor({ type: 'string', enum: ['active', 'archived'] }, bare)).toBe('active');
    });

    it('uses a numeric minimum rather than a value the schema forbids', () => {
        expect(scalarFor({ type: 'integer', minimum: 5 }, bare)).toBe(5);
        expect(scalarFor({ type: 'number', minimum: 0 }, bare)).toBe(0);
    });

    it('falls back to 1 for a number with no minimum', () => {
        expect(scalarFor({ type: 'integer' }, bare)).toBe(1);
    });

    it('returns true for a boolean', () => {
        expect(scalarFor({ type: 'boolean' }, bare)).toBe(true);
    });

    it('resolves a known format, and only a known one', () => {
        expect(scalarFor({ type: 'string', format: 'date-time' }, bare)).toBe(
            DEFAULT_FORMATS['date-time']
        );
        expect(scalarFor({ type: 'string', format: 'uri' }, bare)).toBe(DEFAULT_FORMATS.uri);
        expect(scalarFor({ type: 'string', format: 'hostname' }, bare)).toBe('string');
    });

    it('resolves a format the caller supplied', () => {
        const resolver = resolverFrom({ byFormat: { email: 'seed@example.com' } });
        expect(scalarFor({ type: 'string', format: 'email' }, resolver)).toBe('seed@example.com');
    });

    it('treats an untyped schema as a string', () => {
        expect(scalarFor({}, bare)).toBe('string');
    });

    it('falls back to the string placeholder when a format is declared but unknown', () => {
        expect(scalarFor({ type: 'string', format: 'uuid' }, bare)).toBe('string');
    });

    it('ignores an empty enum rather than reading past the end of it', () => {
        expect(scalarFor({ type: 'boolean', enum: [] }, bare)).toBe(true);
    });
});

describe('exampleFor', () => {
    it('returns null for a missing schema', () => {
        expect(exampleFor(emptyContract, bare, undefined)).toBeNull();
    });

    it("lets the schema's own example win over every source", () => {
        const resolver = resolverFrom({ byProperty: { productId: 'seeded' } });
        const schema: Schema = { type: 'string', example: 'declared' };

        expect(exampleFor(emptyContract, resolver, schema, 'productId')).toBe('declared');
    });

    it('falls back to `default` when there is no example', () => {
        expect(exampleFor(emptyContract, bare, { type: 'string', default: 'fallback' })).toBe(
            'fallback'
        );
    });

    it('resolves a leaf by property name', () => {
        const resolver = resolverFrom({ byProperty: { productId: 'abc123' } });
        expect(exampleFor(emptyContract, resolver, { type: 'string' }, 'productId')).toBe('abc123');
    });

    it('does NOT collapse an object into a scalar of the same property name', () => {
        // `data` naming a seeded scalar must not flatten a whole envelope into that scalar.
        const resolver = resolverFrom({ byProperty: { data: 'scalar' } });
        const object: Schema = { type: 'object', properties: { id: { type: 'string' } } };

        expect(exampleFor(emptyContract, resolver, object, 'data')).toEqual({ id: 'string' });
    });

    it('passes the property name DOWN to array items', () => {
        // `productIds: string[]` should hold product ids, not placeholders — so the name applies
        // to each element even though it cannot apply to the array itself.
        const resolver = resolverFrom({ byProperty: { productIds: 'p1' } });
        const array: Schema = { type: 'array', items: { type: 'string' } };

        expect(exampleFor(emptyContract, resolver, array, 'productIds')).toEqual(['p1']);
    });

    it('fills a $ref entity from byEntity, field by field', () => {
        const contract: Contract = {
            paths: {},
            components: {
                schemas: {
                    Product: {
                        type: 'object',
                        properties: {
                            id: { type: 'string' },
                            title: { type: 'string' },
                            stock: { type: 'integer' }
                        }
                    }
                }
            }
        };
        const resolver = resolverFrom({ byEntity: { Product: { id: 'p1', title: 'Seeded' } } });

        expect(exampleFor(contract, resolver, { $ref: '#/components/schemas/Product' })).toEqual({
            id: 'p1',
            title: 'Seeded',
            stock: 1
        });
    });

    it('drops an entity field the schema no longer declares', () => {
        const contract: Contract = {
            paths: {},
            components: {
                schemas: { Product: { type: 'object', properties: { id: { type: 'string' } } } }
            }
        };
        const resolver = resolverFrom({
            byEntity: { Product: { id: 'p1', removedColumn: 'gone' } }
        });

        expect(exampleFor(contract, resolver, { $ref: '#/components/schemas/Product' })).toEqual({
            id: 'p1'
        });
    });

    it('merges allOf members into one object', () => {
        const schema: Schema = {
            allOf: [
                { type: 'object', properties: { a: { type: 'string' } } },
                { type: 'object', properties: { b: { type: 'boolean' } } }
            ]
        };

        expect(exampleFor(emptyContract, bare, schema)).toEqual({ a: 'string', b: true });
    });

    it('takes the first variant of oneOf and of anyOf', () => {
        expect(exampleFor(emptyContract, bare, { oneOf: [{ type: 'boolean' }, {}] })).toBe(true);
        expect(exampleFor(emptyContract, bare, { anyOf: [{ type: 'integer' }, {}] })).toBe(1);
    });

    it('prefers oneOf to anyOf when a schema declares both', () => {
        const schema: Schema = { oneOf: [{ type: 'boolean' }], anyOf: [{ type: 'integer' }] };
        expect(exampleFor(emptyContract, bare, schema)).toBe(true);
    });

    it('breaks a $ref cycle instead of recursing until the stack gives out', () => {
        const contract: Contract = {
            paths: {},
            components: {
                schemas: {
                    Node: {
                        type: 'object',
                        properties: {
                            id: { type: 'string' },
                            child: { $ref: '#/components/schemas/Node' }
                        }
                    }
                }
            }
        };

        expect(exampleFor(contract, bare, { $ref: '#/components/schemas/Node' })).toEqual({
            id: 'string',
            child: null
        });
    });

    it('wraps an array item in a single-element array', () => {
        expect(
            exampleFor(emptyContract, bare, { type: 'array', items: { type: 'boolean' } })
        ).toEqual([true]);
    });
});

describe('defaultEnvelope', () => {
    it('restates the HTTP status and the response label', () => {
        const body = { success: true, status: 1, message: 'string', data: null };

        expect(defaultEnvelope(body, 404, 'Not Found')).toEqual({
            success: true,
            status: 404,
            message: 'Not Found',
            data: null
        });
    });

    it('leaves a body that declares neither field untouched', () => {
        expect(defaultEnvelope({ id: 'x' }, 200, 'OK')).toEqual({ id: 'x' });
    });

    it('does not invent a field of the wrong type', () => {
        // A `status` that is a string is a different concept — an order status, say — and
        // overwriting it with an HTTP code would be actively wrong.
        const body = { status: 'shipped', message: 42 };
        expect(defaultEnvelope(body, 200, 'OK')).toEqual({ status: 'shipped', message: 42 });
    });

    it('passes scalars, arrays and null straight through', () => {
        expect(defaultEnvelope(null, 200, 'OK')).toBeNull();
        expect(defaultEnvelope('text', 200, 'OK')).toBe('text');
        expect(defaultEnvelope([{ status: 1 }], 200, 'OK')).toEqual([{ status: 1 }]);
    });
});
