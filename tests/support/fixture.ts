/**
 * @file One small contract that exercises every branch worth exercising, and the seed data behind
 * it.
 *
 * Deliberately hand-written rather than lifted from a real API: a fixture whose every field is
 * there for a reason is one a failing test can be read against. What it covers, and why:
 *
 *   - a `$ref` to a component entity          → `byEntity` substitution
 *   - a leaf named `productId`                → `byProperty` substitution
 *   - a `format: email` leaf                  → `byFormat` substitution
 *   - a REQUIRED and an OPTIONAL query param  → only the required one reaches the URL
 *   - a path parameter                        → `pathParam` substitution
 *   - a secured and an open operation         → auth blocks appear only where declared
 *   - an operation with a body override       → credentials a schema cannot produce
 *   - an envelope with `status` and `message` → the two fields a schema gets wrong
 *   - a self-referencing schema               → the `$ref` cycle guard
 *   - an operation with NO declared responses → the case a "has responses" filter would eat
 */

import type { Contract, Probe, Section, ValueSources } from '../../src/index';

/* ── The dataset the fixture API is seeded with ───────────────────────────────────────────────── */

/** The id `byProperty`, `pathParam` and the probes' `{{seedProductId}}` all resolve to. */
export const SEED_PRODUCT_ID = '65dc8a99604c307b702b5ccc';

/** A second id, so a `pathParam` that branches on the template has two answers to pick between. */
export const SEED_USER_ID = '65dc8a99604c307b702b5aaa';

/** What `byFormat.email` and the login override both supply. */
export const SEED_EMAIL = 'user@example.com';

/** The same, for `format: password` — the one value no schema can invent. */
export const SEED_PASSWORD = 'correct-horse';

/** The contract itself. Every path in it is listed by a section below. */
export const fixtureSpec: Contract = {
    info: { title: 'Fixture API', version: '1.0.0' },
    servers: [
        { url: 'http://localhost:3000', description: 'Local' },
        { url: 'https://api.example.com', description: 'Production' }
    ],
    paths: {
        '/products': {
            get: {
                operationId: 'listProducts',
                summary: 'List products',
                tags: ['Products'],
                parameters: [
                    { name: 'page', in: 'query', required: true, schema: { type: 'integer' } },
                    { name: 'search', in: 'query', required: false, schema: { type: 'string' } }
                ],
                responses: {
                    '200': {
                        description: 'Products',
                        content: {
                            'application/json': {
                                schema: { $ref: '#/components/schemas/ProductListEnvelope' }
                            }
                        }
                    }
                }
            },
            post: {
                operationId: 'createProduct',
                summary: 'Create a product',
                tags: ['Products'],
                security: [{ bearer: [] }],
                requestBody: {
                    content: {
                        'application/json': {
                            schema: { $ref: '#/components/schemas/Product' }
                        }
                    }
                },
                responses: {
                    '201': { description: 'Created' },
                    '401': { description: 'Unauthorized' }
                }
            }
        },
        '/products/{id}': {
            get: {
                operationId: 'getProduct',
                summary: 'Get a product',
                tags: ['Products'],
                responses: {
                    '200': {
                        description: 'The product',
                        content: {
                            'application/json': {
                                schema: { $ref: '#/components/schemas/ProductEnvelope' }
                            }
                        }
                    },
                    '404': { description: 'Not Found' }
                }
            }
        },
        '/cart': {
            get: {
                operationId: 'getCart',
                summary: 'Get cart',
                tags: ['Cart'],
                security: [{ bearer: [] }],
                responses: { '200': { description: 'Cart items' } }
            },
            post: {
                operationId: 'addToCart',
                summary: 'Add to cart',
                tags: ['Cart'],
                security: [{ bearer: [] }],
                requestBody: {
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: {
                                    productId: { type: 'string' },
                                    quantity: { type: 'integer', minimum: 1 }
                                }
                            }
                        }
                    }
                },
                // No `responses` at all — an endpoint with a documentation gap. It must still
                // reach the mock server, which is why probes are flagged rather than inferred.
                responses: {}
            }
        },
        '/account/login': {
            post: {
                operationId: 'login',
                summary: 'Log in',
                tags: ['Auth'],
                requestBody: {
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: {
                                    email: { type: 'string', format: 'email' },
                                    password: { type: 'string', format: 'password' }
                                }
                            }
                        }
                    }
                },
                responses: { '200': { description: 'Logged in' } }
            }
        }
    },
    components: {
        schemas: {
            Product: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    title: { type: 'string' },
                    price: { type: 'number' },
                    active: { type: 'boolean' },
                    // A product that lists related products — the cycle the guard must break.
                    related: { type: 'array', items: { $ref: '#/components/schemas/Product' } }
                }
            },
            ProductEnvelope: {
                type: 'object',
                properties: {
                    success: { type: 'boolean' },
                    status: { type: 'integer' },
                    message: { type: 'string' },
                    data: { $ref: '#/components/schemas/Product' }
                }
            },
            ProductListEnvelope: {
                type: 'object',
                properties: {
                    success: { type: 'boolean' },
                    status: { type: 'integer' },
                    message: { type: 'string' },
                    data: { type: 'array', items: { $ref: '#/components/schemas/Product' } }
                }
            }
        }
    }
};

/** The grouping. `account` carries an explicit label, so `folderName` has both cases to cover. */
export const fixtureSections: Section[] = [
    { name: 'products', paths: ['/products', '/products/{id}'] },
    { name: 'cart', paths: ['/cart'] },
    { name: 'account', label: 'Account & Auth', paths: ['/account/login'] }
];

/** One entry per rung of the resolution ladder, so each has a case that reaches it. */
export const fixtureValues: ValueSources = {
    byProperty: {
        id: SEED_PRODUCT_ID,
        productId: SEED_PRODUCT_ID,
        title: 'Seeded Product',
        price: 19.99,
        quantity: 2,
        page: 1
    },
    byEntity: {
        Product: {
            id: SEED_PRODUCT_ID,
            title: 'Seeded Product',
            price: 19.99,
            active: true
        }
    },
    byOperation: {
        'POST /account/login': { email: SEED_EMAIL, password: SEED_PASSWORD }
    },
    byFormat: {
        email: SEED_EMAIL,
        password: SEED_PASSWORD
    },
    pathParam: (name, template) => {
        if (name !== 'id') return;
        return template.startsWith('/products') ? SEED_PRODUCT_ID : SEED_USER_ID;
    },
    tokens: {
        seedProductId: SEED_PRODUCT_ID,
        seedUserId: SEED_USER_ID
    }
};

/**
 * Two probes on one section: one secured with a body, one anonymous with a query and a header.
 * Between them they cover every optional field a probe has.
 */
export const fixtureProbes: Record<string, Probe[]> = {
    cart: [
        {
            name: 'Probe: a quantity the schema forbids',
            why: 'Zero, where the contract requires at least one.',
            method: 'post',
            path: '/cart',
            auth: 'bearer',
            body: { productId: '{{seedProductId}}', quantity: 0 }
        },
        {
            name: 'Probe: add without a token',
            why: 'The contract describes the 401 but not a request that earns one.',
            method: 'POST',
            path: '/cart?dryRun=true',
            headers: { 'X-Debug': 'probe' }
        }
    ]
};

/** No `mockoon` block and no `defaultBaseUrl`, so both defaults are exercised. */
export const fixtureCollection = { name: 'Fixture API' };

/**
 * Everything above, as one `generateCollections` call's options.
 *
 * A function rather than a constant, so the options are built inside the test that uses them.
 * Stryker attributes execution to the test that caused it, and work done while a module is being
 * collected belongs to no test — see the note at the top of `tests/integration/generate.test.ts`.
 *
 * @returns the fixture options, ready to pass to `generateCollections`
 */
export const fixtureOptions = () => ({
    spec: fixtureSpec,
    sections: fixtureSections,
    values: fixtureValues,
    probes: fixtureProbes,
    collection: fixtureCollection
});
