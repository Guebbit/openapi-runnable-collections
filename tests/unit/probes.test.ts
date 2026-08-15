/**
 * @file Probes: reading them, checking them, and resolving their tokens.
 *
 * Probes are hand-written YAML, so the malformed ones are the expected case rather than the exotic
 * one — most of what is below asserts that a bad probe fails with a message naming the file and
 * the position. The other half is the token pass, where the requirement is the opposite of
 * Mustache's default: an unknown token throws, because a probe that sends the literal
 * `{{seedProductId}}` tests nothing and looks like it passed.
 */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
    applyTokens,
    applyTokensDeep,
    loadProbeSections,
    loadProbes,
    probeRequests
} from '../../src/probes';
import { resolverFrom } from '../../src/values';

const resolver = resolverFrom({ tokens: { seedProductId: 'p1', seedUserId: 'u1' } });

describe('applyTokens', () => {
    it('replaces every occurrence, not just the first', () => {
        expect(applyTokens('{{seedProductId}}/{{seedProductId}}', resolver.tokens)).toBe('p1/p1');
    });

    it('leaves text with no tokens alone', () => {
        expect(applyTokens('/cart/items', resolver.tokens)).toBe('/cart/items');
    });

    it('throws on an unknown token rather than sending the placeholder', () => {
        // A probe that silently sent the literal `{{typo}}` would pass every check and test
        // nothing, which is the failure this package exists to prevent.
        expect(() => applyTokens('{{typo}}', resolver.tokens)).toThrow(
            '[collections] probe refers to {{typo}}, which is not a known token.\n' +
                '  Known: seedProductId, seedUserId'
        );
    });

    it('says so plainly when no tokens are declared at all', () => {
        expect(() => applyTokens('{{any}}', {})).toThrow(/none declared/);
    });
});

describe('applyTokensDeep', () => {
    it('walks objects, arrays and nested combinations of both', () => {
        const body = {
            productId: '{{seedProductId}}',
            owners: ['{{seedUserId}}', { id: '{{seedUserId}}' }],
            quantity: 0,
            active: true,
            missing: null
        };

        expect(applyTokensDeep(body, resolver.tokens)).toEqual({
            productId: 'p1',
            owners: ['u1', { id: 'u1' }],
            quantity: 0,
            active: true,
            missing: null
        });
    });

    it('leaves non-strings exactly as they were', () => {
        expect(applyTokensDeep(42, resolver.tokens)).toBe(42);
        expect(applyTokensDeep(null, resolver.tokens)).toBeNull();
        expect(applyTokensDeep(false, resolver.tokens)).toBe(false);
    });
});

describe('loadProbes', () => {
    const scratch = mkdtempSync(path.join(tmpdir(), 'orc-probes-'));

    it('reads a YAML list', () => {
        const file = path.join(scratch, 'probes.yml');
        writeFileSync(file, '- name: A\n  why: B\n  method: POST\n  path: /x\n');

        expect(loadProbes(file)).toEqual([{ name: 'A', why: 'B', method: 'POST', path: '/x' }]);
    });

    it('reads an empty file as no probes rather than as null', () => {
        const file = path.join(scratch, 'empty.yml');
        writeFileSync(file, '# nothing yet\n');

        expect(loadProbes(file)).toEqual([]);
    });

    /**
     * A probe file is hand-written, so a malformed one is the expected mistake, not a rare one.
     *
     * Every case here asserts the WHOLE message, hint line included. A message is the entire
     * output of a rejection — the hint is the half that says what to do about it, and an assertion
     * that matches only the first line lets the second be emptied without a test noticing.
     */
    describe('rejects what it cannot use, naming where', () => {
        const write = (name: string, yaml: string): string => {
            const file = path.join(scratch, name);
            writeFileSync(file, yaml);
            return file;
        };

        it('names the file and the position of a probe missing fields', () => {
            const file = write('missing.yml', '- name: A\n  method: POST\n');

            expect(() => loadProbes(file)).toThrow(
                `[collections] ${file} #1 is missing: why, path.\n` +
                    '  Every probe declares a name, a why, a method and a path.'
            );
        });

        it('counts positions from one, as the file reads', () => {
            const file = write(
                'second.yml',
                '- name: A\n  why: B\n  method: POST\n  path: /x\n- name: C\n'
            );

            expect(() => loadProbes(file)).toThrow(
                `[collections] ${file} #2 is missing: why, method, path.`
            );
        });

        it('rejects a why that is present but empty — it documents nothing', () => {
            const file = write(
                'blank-why.yml',
                "- name: A\n  why: '   '\n  method: POST\n  path: /x\n"
            );

            expect(() => loadProbes(file)).toThrow(
                `[collections] ${file} #1 has an empty why.\n` +
                    "  A probe's why is what it proves — it becomes the request's description."
            );
        });

        /*
         * Both halves of the auth rule in one case, deliberately.
         *
         * The rejection alone cannot pin the guard: a condition mutated to always-throw still
         * produces this exact message for a probe that really does declare `basic`. Only a probe
         * the guard has to LET THROUGH tells the two apart, so the accepted one is asserted here
         * rather than in a separate case that the rejection's mutants never run.
         */
        it('rejects an auth it cannot send, and passes the one it can', () => {
            const rejected = write(
                'auth-basic.yml',
                '- name: A\n  why: B\n  method: POST\n  path: /x\n  auth: basic\n'
            );
            const accepted = write(
                'auth-bearer.yml',
                '- name: A\n  why: B\n  method: POST\n  path: /x\n  auth: bearer\n'
            );

            // Written here rather than reused from another case: a mutation run executes one test
            // at a time, so a file another test wrote does not exist when this one runs alone.
            const anonymous = write(
                'auth-none.yml',
                '- name: A\n  why: B\n  method: POST\n  path: /x\n'
            );

            expect(() => loadProbes(rejected)).toThrow(
                `[collections] ${rejected} #1 declares auth: "basic".\n` +
                    "  The only value is 'bearer'; omit it for an anonymous call."
            );
            expect(loadProbes(accepted)[0]?.auth).toBe('bearer');
            // An omitted auth is the anonymous call the message points at, and must survive too.
            expect(loadProbes(anonymous)[0]?.auth).toBeUndefined();
        });

        it('rejects a list entry that is not a mapping at all', () => {
            const file = write('scalar.yml', '- just a string\n');

            expect(() => loadProbes(file)).toThrow(
                `[collections] ${file} #1 is not a probe: expected a mapping of fields.`
            );
        });

        it('rejects an entry that is null — an empty `-` in the file', () => {
            const file = write(
                'null-entry.yml',
                '- name: A\n  why: B\n  method: POST\n  path: /x\n-\n'
            );

            expect(() => loadProbes(file)).toThrow(
                `[collections] ${file} #2 is not a probe: expected a mapping of fields.`
            );
        });

        it('rejects a nested list, which is not a probe either', () => {
            const file = write('nested.yml', '- - name: A\n');

            expect(() => loadProbes(file)).toThrow(
                `[collections] ${file} #1 is not a probe: expected a mapping of fields.`
            );
        });

        it('rejects a section map where a bare list belongs', () => {
            const file = write('map.yml', 'cart:\n  - name: A\n');

            expect(() => loadProbes(file)).toThrow(
                `[collections] ${file} is not a list of probes.`
            );
        });
    });
});

describe('loadProbeSections', () => {
    const scratch = mkdtempSync(path.join(tmpdir(), 'orc-sections-'));
    /**
     * A probe file on disk, since the loaders take a path rather than text.
     *
     * @param name - the filename, which the error messages quote back
     * @param yaml - its contents
     * @returns the path just written
     */
    const write = (name: string, yaml: string): string => {
        const file = path.join(scratch, name);
        writeFileSync(file, yaml);
        return file;
    };

    it('reads a section map into the shape generateCollections takes', () => {
        const file = write(
            'probes.yml',
            'cart:\n' +
                '  - name: A\n    why: B\n    method: POST\n    path: /cart\n' +
                'account:\n' +
                '  - name: C\n    why: D\n    method: GET\n    path: /account\n'
        );

        expect(loadProbeSections(file)).toEqual({
            cart: [{ name: 'A', why: 'B', method: 'POST', path: '/cart' }],
            account: [{ name: 'C', why: 'D', method: 'GET', path: '/account' }]
        });
    });

    it('reads an empty file as no sections rather than as null', () => {
        expect(loadProbeSections(write('empty.yml', '# nothing yet\n'))).toEqual({});
    });

    it('names the section as well as the position when a probe is malformed', () => {
        const file = write('bad.yml', 'cart:\n  - name: A\n');

        expect(() => loadProbeSections(file)).toThrow(
            `[collections] ${file} → cart #1 is missing: why, method, path.\n` +
                '  Every probe declares a name, a why, a method and a path.'
        );
    });

    /*
     * A bare list is the likeliest way to reach the wrong loader, so the message has to do more
     * than refuse: it names the shape expected AND the loader that reads the shape given. Asserted
     * whole, because a hint pointing at nothing is the failure worth catching here.
     */
    it('rejects a bare list, and says which loader reads one', () => {
        const file = write('list.yml', '- name: A\n  why: B\n  method: POST\n  path: /x\n');

        expect(() => loadProbeSections(file)).toThrow(
            `[collections] ${file} is not a map of sections.\n` +
                "  Expected 'section-name:' keys, each holding a list. " +
                'A file holding one bare list is what loadProbes reads.'
        );
    });

    it('rejects a section whose value is not a list', () => {
        const file = write('scalar-section.yml', 'cart: nope\n');

        expect(() => loadProbeSections(file)).toThrow(`${file} → cart is not a list of probes.`);
    });

    /*
     * A document that is neither a map nor a list — a file holding a bare scalar.
     *
     * The only input the `typeof` half of the guard catches on its own: a list is caught by
     * `Array.isArray` and a map is what the function wants. Without this case the `typeof` test
     * can be deleted outright and every other case here still passes, which is exactly what
     * mutation testing reported.
     */
    it('rejects a document that is a bare scalar, not a map at all', () => {
        const file = write('scalar-doc.yml', 'just a string\n');

        expect(() => loadProbeSections(file)).toThrow(
            `[collections] ${file} is not a map of sections.\n` +
                "  Expected 'section-name:' keys, each holding a list. " +
                'A file holding one bare list is what loadProbes reads.'
        );
    });
});

describe('probeRequests', () => {
    const [withBody, anonymous] = probeRequests(
        'cart',
        [
            {
                name: 'Reject a zero quantity',
                why: 'The contract cannot express a body it forbids.',
                method: 'post',
                path: '/cart/items',
                auth: 'bearer',
                body: { productId: '{{seedProductId}}', quantity: 0 }
            },
            {
                name: 'Add without a token',
                why: 'Earns the 401 the contract only describes.',
                method: 'POST',
                path: '/cart/items?dryRun=true',
                headers: { 'X-Debug': 'probe' }
            }
        ],
        resolver
    );

    it('uppercases the method however it was written', () => {
        expect(withBody!.method).toBe('POST');
    });

    it('carries the `why` through as the description', () => {
        expect(withBody!.description).toBe('The contract cannot express a body it forbids.');
    });

    it('resolves tokens in the body', () => {
        expect(withBody!.body).toEqual({ productId: 'p1', quantity: 0 });
    });

    it('marks bearer auth as secured, and its absence as not', () => {
        expect(withBody!.secured).toBe(true);
        expect(anonymous!.secured).toBe(false);
    });

    it('splits a query string off the path', () => {
        expect(anonymous!.resolvedPath).toBe('/cart/items');
        expect(anonymous!.query).toBe('?dryRun=true');
    });

    it('leaves the query empty when the path has none', () => {
        expect(withBody!.query).toBe('');
    });

    it('carries declared headers', () => {
        expect(anonymous!.headers).toEqual({ 'X-Debug': 'probe' });
    });

    it('declares no responses — inventing one would defeat sending it', () => {
        expect(withBody!.responses).toEqual([]);
    });

    it('flags itself as a probe so the mock server can skip it', () => {
        expect(withBody!.probe).toBe(true);
    });

    it('tags itself Probe, so a reader can see which requests are not from the contract', () => {
        expect(withBody!.tags).toEqual(['Probe']);
    });

    it('leaves a body-less probe with no body rather than an empty one', () => {
        expect(anonymous!.body).toBeUndefined();
    });

    it('returns nothing for a section that declares none', () => {
        expect(probeRequests('products', [], resolver)).toEqual([]);
    });
});
