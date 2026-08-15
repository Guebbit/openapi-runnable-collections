/**
 * @file The tool-neutral request model.
 *
 * Everything downstream reads this and nothing else, so a mistake here appears identically in all
 * four dialects — which is why it gets the densest cases in the suite.
 */

import { buildRequests } from '../../src/requests';
import { defaultEnvelope, resolverFrom } from '../../src/values';
import {
    fixtureSections,
    fixtureSpec,
    fixtureValues,
    fixtureProbes,
    SEED_EMAIL,
    SEED_PASSWORD,
    SEED_PRODUCT_ID
} from '../support/fixture';
import type { CollectionRequest, Contract } from '../../src/types';

/**
 * `buildRequests` over the fixture, with anything a case needs to differ swapped in.
 *
 * @param overrides - the options to replace; everything else comes from the fixture
 * @returns the flat request list
 */
const build = (overrides: Partial<Parameters<typeof buildRequests>[0]> = {}) =>
    buildRequests({
        contract: fixtureSpec,
        sections: fixtureSections,
        resolver: resolverFrom(fixtureValues),
        probes: fixtureProbes,
        envelope: defaultEnvelope,
        ...overrides
    });

/**
 * One request out of the list, by the pair that identifies it.
 *
 * Asserted non-null: a case naming an operation the fixture does not declare is the test's own
 * bug, and should fail on the next line rather than read as a passing `undefined`.
 *
 * @param requests - what `build` returned
 * @param method - the verb, uppercase
 * @param template - the contract's path template
 * @returns the matching request
 */
const find = (requests: CollectionRequest[], method: string, template: string) =>
    requests.find((request) => request.method === method && request.template === template)!;

describe('buildRequests', () => {
    const requests = build();

    it('emits every operation the contract declares', () => {
        expect(requests.filter((request) => !request.probe)).toHaveLength(6);
    });

    it('keeps sections in the order they were given, and paths in theirs', () => {
        const order = requests.filter((r) => !r.probe).map((r) => `${r.method} ${r.template}`);

        expect(order).toEqual([
            'GET /products',
            'POST /products',
            'GET /products/{id}',
            'GET /cart',
            'POST /cart',
            'POST /account/login'
        ]);
    });

    it("puts a section's probes after its contract-derived requests", () => {
        const cart = requests.filter((request) => request.section === 'cart');

        expect(cart.map((request) => request.probe ?? false)).toEqual([false, false, true, true]);
    });

    it('files each request under the section that owns its path', () => {
        expect(find(requests, 'GET', '/products').section).toBe('products');
        expect(find(requests, 'GET', '/cart').section).toBe('cart');
    });

    it('fills a path parameter from the caller resolver', () => {
        expect(find(requests, 'GET', '/products/{id}').resolvedPath).toBe(
            `/products/${SEED_PRODUCT_ID}`
        );
    });

    it('includes required query parameters and omits optional ones', () => {
        expect(find(requests, 'GET', '/products').query).toBe('?page=1');
    });

    it('leaves the query empty when nothing is required', () => {
        expect(find(requests, 'GET', '/cart').query).toBe('');
    });

    it('applies a body override where a schema cannot produce a working value', () => {
        expect(find(requests, 'POST', '/account/login').body).toEqual({
            email: SEED_EMAIL,
            password: SEED_PASSWORD
        });
    });

    it('builds a body from the seeded entity when there is no override', () => {
        expect(find(requests, 'POST', '/products').body).toMatchObject({
            id: SEED_PRODUCT_ID,
            title: 'Seeded Product',
            price: 19.99,
            active: true
        });
    });

    it('leaves a GET with no request body without one', () => {
        expect(find(requests, 'GET', '/products').body).toBeUndefined();
    });

    it('marks an operation secured only when it declares a non-empty security list', () => {
        expect(find(requests, 'POST', '/products').secured).toBe(true);
        expect(find(requests, 'GET', '/products').secured).toBe(false);
    });

    it('names a request by its summary', () => {
        expect(find(requests, 'GET', '/products').name).toBe('List products');
    });

    it('sorts responses by status so the success case is first', () => {
        expect(find(requests, 'POST', '/products').responses.map((r) => r.status)).toEqual([
            201, 401
        ]);
    });

    it('runs response bodies through the envelope', () => {
        const [ok] = find(requests, 'GET', '/products/{id}').responses;

        expect(ok!.body).toMatchObject({ status: 200, message: 'The product' });
    });

    it('gives a response with no content a null body rather than an invented one', () => {
        const [created] = find(requests, 'POST', '/products').responses;
        expect(created!.body).toBeNull();
    });

    it('keeps an operation that declares NO responses', () => {
        // The case a "filter out anything with no responses" shortcut would silently eat.
        const cart = find(requests, 'POST', '/cart');

        expect(cart).toBeDefined();
        expect(cart.probe).toBeUndefined();
        expect(cart.responses).toEqual([]);
    });
});

describe('buildRequests — the fields an operation may simply not have', () => {
    /**
     * The one request a minimal contract produces, so a case can leave out exactly one field.
     *
     * @param operation - the operation, with only the fields under test
     * @returns the built request
     */
    const bare = (operation: Record<string, unknown>) => {
        const contract: Contract = { paths: { '/thing': { get: operation } } };
        return build({ contract, sections: [{ name: 's', paths: ['/thing'] }], probes: {} })[0]!;
    };

    // A collection showing `undefined` where a description belongs is worse than one showing
    // nothing, and a `tags` of undefined breaks every emitter that maps over it.
    it('describes an operation that says nothing with the empty string, not undefined', () => {
        expect(bare({}).description).toBe('');
    });

    it('gives an untagged operation an empty tag list rather than no list', () => {
        expect(bare({}).tags).toEqual([]);
    });

    it('prefers the description over the summary, which the name already carries', () => {
        const request = bare({ summary: 'Short', description: 'The longer prose' });

        expect(request.name).toBe('Short');
        expect(request.description).toBe('The longer prose');
    });
});

describe('buildRequests — query parameters', () => {
    /**
     * The query string one set of parameters produces.
     *
     * Run against an empty resolver, so every value comes from the schema and the assertions read
     * as what the parameter itself decides rather than what the fixture seeded.
     *
     * @param parameters - the operation's parameters, of any `in` and requiredness
     * @returns the query string, `?` and all, or an empty string
     */
    const queryOf = (parameters: unknown[]): string => {
        const contract = { paths: { '/q': { get: { parameters } } } } as unknown as Contract;
        return build({
            contract,
            sections: [{ name: 's', paths: ['/q'] }],
            probes: {},
            resolver: resolverFrom()
        })[0]!.query;
    };

    // Only `in: query` and only `required`. A header parameter in the URL is a broken request; an
    // optional filter nobody asked for is the first thing a reader has to delete.
    it('takes required query parameters and nothing else', () => {
        expect(
            queryOf([
                { name: 'page', in: 'query', required: true, schema: { type: 'integer' } },
                { name: 'search', in: 'query', required: false, schema: { type: 'string' } },
                { name: 'X-Trace', in: 'header', required: true, schema: { type: 'string' } },
                { name: 'sid', in: 'cookie', required: true, schema: { type: 'string' } }
            ])
        ).toBe('?page=1');
    });

    it('renders a parameter the contract forgot to name rather than writing undefined', () => {
        expect(queryOf([{ in: 'query', required: true, schema: { type: 'string' } }])).toBe(
            '?=string'
        );
    });
});

describe('buildRequests — response ordering', () => {
    // Three, in reverse, because two can be reordered by an arithmetic slip that still looks
    // sorted: the mock server serves the FIRST response by default, so this decides whether a
    // route answers 200 or 500 out of the box.
    it('sorts every declared response by status, lowest first', () => {
        const contract: Contract = {
            paths: {
                '/thing': {
                    get: {
                        responses: {
                            '500': { description: 'Boom' },
                            '404': { description: 'Gone' },
                            '200': { description: 'Fine' }
                        }
                    }
                }
            }
        };

        const [request] = build({
            contract,
            sections: [{ name: 's', paths: ['/thing'] }],
            probes: {},
            resolver: resolverFrom()
        });

        expect(request!.responses.map((response) => response.status)).toEqual([200, 404, 500]);
    });
});

describe('buildRequests — a body override is keyed by method AND path', () => {
    /*
     * The key is `POST /account/login`, not the path alone: two operations on one path need
     * different bodies, and a lookup that ignored the method would hand both the same one.
     */
    it('applies an override only to the operation whose method and path match', () => {
        const contract: Contract = {
            paths: {
                '/thing': {
                    post: {
                        requestBody: {
                            content: { 'application/json': { schema: { type: 'object' } } }
                        }
                    },
                    put: {
                        requestBody: {
                            content: { 'application/json': { schema: { type: 'object' } } }
                        }
                    }
                }
            }
        };

        const requests = build({
            contract,
            sections: [{ name: 's', paths: ['/thing'] }],
            probes: {},
            resolver: resolverFrom({ byOperation: { 'POST /thing': { chosen: true } } })
        });

        expect(find(requests, 'POST', '/thing').body).toEqual({ chosen: true });
        expect(find(requests, 'PUT', '/thing').body).not.toEqual({ chosen: true });
    });
});

describe('buildRequests — naming fallbacks', () => {
    /**
     * What the collection calls an operation naming itself this way.
     *
     * @param operation - the operation, carrying whichever naming fields the case is about
     * @returns the request's name
     */
    const named = (operation: Record<string, unknown>): string => {
        const contract: Contract = { paths: { '/thing': { get: operation } } };
        return build({ contract, sections: [{ name: 's', paths: ['/thing'] }], probes: {} })[0]!
            .name;
    };

    it('prefers the summary', () => {
        expect(named({ summary: 'A summary', operationId: 'anId' })).toBe('A summary');
    });

    it('falls back to the operationId', () => {
        expect(named({ operationId: 'anId' })).toBe('anId');
    });

    it('falls back to method and path when the contract names it nothing', () => {
        expect(named({})).toBe('GET /thing');
    });
});

describe('buildRequests — path parameters', () => {
    const contract: Contract = { paths: { '/x/{code}': { get: {} } } };
    const sections = [{ name: 's', paths: ['/x/{code}'] }];

    it('falls back to a property of the same name when the resolver declines', () => {
        const requests = build({
            contract,
            sections,
            probes: {},
            resolver: resolverFrom({ byProperty: { code: 'ABC' } })
        });

        expect(requests[0]!.resolvedPath).toBe('/x/ABC');
    });

    it('marks a parameter nothing resolves rather than leaving the brace in the URL', () => {
        const requests = build({ contract, sections, probes: {}, resolver: resolverFrom() });
        expect(requests[0]!.resolvedPath).toBe('/x/example');
    });
});

describe('buildRequests — shared path-item parameters', () => {
    it('merges parameters declared on the path item with the operation own', () => {
        const contract: Contract = {
            paths: {
                '/y': {
                    parameters: [
                        { name: 'tenant', in: 'query', required: true, schema: { type: 'string' } }
                    ],
                    get: {
                        parameters: [
                            {
                                name: 'page',
                                in: 'query',
                                required: true,
                                schema: { type: 'integer' }
                            }
                        ]
                    }
                }
            }
        };

        const requests = build({
            contract,
            sections: [{ name: 's', paths: ['/y'] }],
            probes: {},
            resolver: resolverFrom()
        });

        expect(requests[0]!.query).toBe('?tenant=string&page=1');
    });
});

describe('buildRequests — declared examples beat synthesised ones', () => {
    const contract: Contract = {
        paths: {
            '/thing': {
                post: {
                    requestBody: {
                        content: { 'application/json': { example: { hand: 'written' } } }
                    },
                    responses: {
                        '200': {
                            description: 'OK',
                            content: { 'application/json': { example: { also: 'declared' } } }
                        }
                    }
                }
            }
        }
    };

    const [request] = build({
        contract,
        sections: [{ name: 's', paths: ['/thing'] }],
        probes: {},
        resolver: resolverFrom()
    });

    it('uses a request body example the contract states', () => {
        expect(request!.body).toEqual({ hand: 'written' });
    });

    it('uses a response example the contract states', () => {
        expect(request!.responses[0]!.body).toEqual({ also: 'declared' });
    });
});

describe('buildRequests — how a response gets its label', () => {
    /*
     * Three sources, most specific first: what the contract wrote, then Node's own reason phrase
     * for the code, then the code itself. The last rung matters — a collection listing a response
     * as `undefined` is worse than one listing it as `599`.
     */
    it('prefers the description, then the reason phrase, then the bare code', () => {
        const contract: Contract = {
            paths: {
                '/thing': {
                    get: {
                        responses: {
                            '200': { description: 'The thing' },
                            '418': {},
                            '599': {}
                        }
                    }
                }
            }
        };

        const [request] = build({
            contract,
            sections: [{ name: 's', paths: ['/thing'] }],
            probes: {},
            resolver: resolverFrom()
        });

        expect(request!.responses.map((response) => response.label)).toEqual([
            'The thing',
            "I'm a Teapot",
            '599'
        ]);
    });
});

describe('buildRequests — failure', () => {
    it('throws when a section lists a path the contract does not have', () => {
        expect(() =>
            build({ sections: [{ name: 'ghost', paths: ['/nope'] }], probes: {} })
        ).toThrow(/\/nope is listed under the "ghost" section/);
    });
});

describe('buildRequests — response ordering', () => {
    it('sorts by status even when the contract declares them out of order', () => {
        // Mockoon serves the FIRST response by default, so a contract that happens to list its
        // 500 first would otherwise produce a mock server that only ever fails.
        const contract: Contract = {
            paths: {
                '/thing': {
                    get: {
                        responses: {
                            '500': { description: 'Boom' },
                            '200': { description: 'Fine' },
                            '404': { description: 'Gone' }
                        }
                    }
                }
            }
        };

        const [request] = build({
            contract,
            sections: [{ name: 's', paths: ['/thing'] }],
            probes: {},
            resolver: resolverFrom()
        });

        expect(request!.responses.map((response) => response.status)).toEqual([200, 404, 500]);
    });
});

describe('buildRequests — security', () => {
    /**
     * Whether an operation declaring this `security` sends the collection's token.
     *
     * @param security - the operation's security list, or the absence of one
     * @returns the request's `secured` flag
     */
    const securedWith = (security: unknown): boolean => {
        const contract: Contract = { paths: { '/thing': { get: { security } as never } } };
        return build({
            contract,
            sections: [{ name: 's', paths: ['/thing'] }],
            probes: {},
            resolver: resolverFrom()
        })[0]!.secured;
    };

    it('is secured when the operation lists a scheme', () => {
        expect(securedWith([{ bearer: [] }])).toBe(true);
    });

    it('is NOT secured for an EMPTY security list — that is how a spec opts an endpoint out', () => {
        expect(securedWith([])).toBe(false);
    });

    it('is not secured when the operation declares no security at all', () => {
        expect(securedWith(undefined)).toBe(false);
    });
});
