/**
 * @file Laws for the pure helpers, stated over generated inputs rather than chosen ones.
 *
 * These are the functions every emitter leans on, so a mistake in one appears in all four dialects
 * at once. An example test says what one input produces; these say what no input may produce.
 */

import fc from 'fast-check';
import { applyTokens, applyTokensDeep } from '../../src/probes';
import { defaultEnvelope } from '../../src/values';
import { stableId, stableUuid } from '../../src/stable';
import { folderName, indent, jsonEntries } from '../../src/emitters/shared';
import type { Json } from '../../src/types';

/** Deliberately free of `{{`: the token pass is asserted on its own below. */
const plain = fc.string({ maxLength: 20 }).filter((text) => !text.includes('{'));

/** Any JSON value up to three levels deep, its strings drawn from `plain`. */
const json: fc.Arbitrary<Json> = fc.letrec<{ node: Json }>((tie) => ({
    node: fc.oneof(
        { maxDepth: 3, depthSize: 'small' },
        fc.constant(null),
        fc.boolean(),
        fc.integer(),
        plain,
        fc.array(tie('node'), { maxLength: 4 }),
        fc.dictionary(fc.string({ minLength: 1, maxLength: 5 }), tie('node'), { maxKeys: 4 })
    )
})).node;

describe('(stableId, stableUuid) properties', () => {
    /*
     * The whole package is sold on regenerating to a byte-identical document. That claim rests
     * entirely on these two being functions of their input and nothing else — not the clock, not a
     * counter, not the order they were called in.
     */
    test('the same seed always produces the same id', () => {
        fc.assert(
            fc.property(fc.string(), (seed) => {
                expect(stableId(seed)).toBe(stableId(seed));
                expect(stableUuid(seed)).toBe(stableUuid(seed));
            })
        );
    });

    test('an id is always 32 lowercase hex characters', () => {
        fc.assert(
            fc.property(fc.string(), (seed) => {
                expect(stableId(seed)).toMatch(/^[\da-f]{32}$/);
            })
        );
    });

    // Mockoon and Postman validate the SHAPE of a uuid, not its entropy. A hash that failed the
    // shape check would import as a corrupt file rather than as a collection with odd ids.
    test('a uuid always passes a v4 shape check', () => {
        fc.assert(
            fc.property(fc.string(), (seed) => {
                expect(stableUuid(seed)).toMatch(
                    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
                );
            })
        );
    });

    test('different seeds do not collide', () => {
        fc.assert(
            fc.property(fc.string(), fc.string(), (left, right) => {
                fc.pre(left !== right);
                expect(stableId(left)).not.toBe(stableId(right));
            })
        );
    });
});

describe('(applyTokens) properties', () => {
    const tokens = { seedProductId: 'p-1', seedUserId: 'u-1' };

    test('no known placeholder survives the pass', () => {
        fc.assert(
            fc.property(
                fc.array(fc.oneof(plain, fc.constantFrom(...Object.keys(tokens))), {
                    maxLength: 6
                }),
                (parts) => {
                    const text = parts
                        .map((part) => (part in tokens ? `{{${part}}}` : part))
                        .join('/');

                    expect(applyTokens(text, tokens)).not.toContain('{{');
                }
            )
        );
    });

    // A probe silently sending the literal `{{typo}}` tests nothing and looks like it works, which
    // is why an unknown token is an error rather than a passthrough.
    test('an unknown placeholder throws rather than passing through', () => {
        fc.assert(
            fc.property(fc.stringMatching(/^[a-z]{3,8}$/), (name) => {
                fc.pre(!(name in tokens));
                expect(() => applyTokens(`{{${name}}}`, tokens)).toThrow(name);
            })
        );
    });

    test('a value with no placeholders is returned unchanged, at any depth', () => {
        fc.assert(
            fc.property(json, (value) => {
                expect(applyTokensDeep(value, tokens)).toEqual(value);
            })
        );
    });
});

describe('(defaultEnvelope) properties', () => {
    // An API with no envelope must pay nothing for the feature: anything that is not a plain
    // object comes back as the identical value, not a copy and not a wrapper.
    test('a non-object body is returned as the very same value', () => {
        fc.assert(
            fc.property(
                fc.oneof(fc.constant(null), fc.boolean(), fc.integer(), plain, fc.array(json)),
                fc.integer({ min: 100, max: 599 }),
                plain,
                (body, status, label) => {
                    expect(defaultEnvelope(body, status, label)).toBe(body);
                }
            )
        );
    });

    test('an object body keeps every key it arrived with', () => {
        fc.assert(
            fc.property(
                fc.dictionary(fc.string({ minLength: 1, maxLength: 5 }), json, { maxKeys: 5 }),
                fc.integer({ min: 100, max: 599 }),
                plain,
                (body, status, label) => {
                    const enveloped = defaultEnvelope(body, status, label) as Record<string, Json>;
                    expect(Object.keys(enveloped).toSorted()).toEqual(Object.keys(body).toSorted());
                }
            )
        );
    });
});

describe('(indent, jsonEntries, folderName) properties', () => {
    test('indent adds exactly the requested depth, and never pads a blank line', () => {
        fc.assert(
            fc.property(
                fc.array(plain, { minLength: 1, maxLength: 5 }),
                fc.integer({ min: 0, max: 8 }),
                (lines, spaces) => {
                    for (const [position, line] of indent(lines.join('\n'), spaces)
                        .split('\n')
                        .entries())
                        expect(line).toBe(
                            lines[position]!.length > 0
                                ? ' '.repeat(spaces) + lines[position]!
                                : lines[position]
                        );
                }
            )
        );
    });

    // The slices are text until the moment a tool parses them. This is the assertion that the text
    // is still the array it was rendered from — brackets and all — once the scaffolding is added.
    test('jsonEntries, wrapped back in brackets, parses to what it was given', () => {
        fc.assert(
            fc.property(fc.array(json, { maxLength: 5 }), (entries) => {
                const rendered = jsonEntries(entries, 0);
                expect(JSON.parse(`[\n${rendered}]`)).toEqual(entries);
            })
        );
    });

    test('folderName returns a declared label verbatim, and never an empty name', () => {
        fc.assert(
            fc.property(fc.stringMatching(/^[a-z][a-z-]{0,10}$/), plain, (name, label) => {
                expect(folderName({ name, label })).toBe(label);
                expect(folderName({ name })).toHaveLength(name.length);
            })
        );
    });
});
