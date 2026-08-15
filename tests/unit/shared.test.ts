/**
 * @file The helpers every emitter leans on, so a mistake in one shows up in all four dialects.
 *
 * The indentation and joining rules get the most attention, because they are what makes a bundle
 * exactly the concatenation of its slices. An off-by-one in `indent`, or a comma `joinEntries`
 * puts after the last entry instead of between entries, produces a document that no longer parses
 * — from four emitters that are individually correct.
 */

import {
    baseUrlOf,
    bodyText,
    environmentsOf,
    folderName,
    indent,
    jsonBlock,
    jsonEntries,
    yamlBlock,
    type EmitterContext
} from '../../src/emitters/shared';
import { DEFAULT_GENERATED_AT } from '../../src/stable';
import type { Contract } from '../../src/types';

/**
 * An emitter context around one contract.
 *
 * @param contract - the document under test, usually declaring just the `servers` a case needs
 * @param name - the collection's name
 * @returns the context, stamped with the fixed `generatedAt`
 */
const contextFor = (contract: Contract, name = 'API'): EmitterContext => ({
    contract,
    info: { name },
    generatedAt: DEFAULT_GENERATED_AT
});

describe('indent', () => {
    it('indents every non-empty line', () => {
        expect(indent('a\nb', 2)).toBe('  a\n  b');
    });

    it('leaves blank lines blank rather than filling them with spaces', () => {
        // Trailing whitespace on an otherwise empty line is what a formatter strips, and a
        // stripped byte is a stale-fragment failure on the next run.
        expect(indent('a\n\nb', 2)).toBe('  a\n\n  b');
    });
});

describe('yamlBlock', () => {
    it('indents and ends with exactly one newline', () => {
        expect(yamlBlock({ a: 1 }, 2)).toBe('  a: 1\n');
    });

    it('does not wrap long values', () => {
        const long = 'x'.repeat(300);
        expect(yamlBlock({ a: long }, 0)).toBe(`a: ${long}\n`);
    });
});

describe('jsonBlock', () => {
    it('pretty-prints at two spaces and indents the whole block', () => {
        expect(jsonBlock({ a: 1 }, 2)).toBe('  {\n    "a": 1\n  }\n');
    });
});

describe('jsonEntries', () => {
    it('drops the enclosing brackets so slices concatenate into one array', () => {
        expect(jsonEntries([{ a: 1 }], 4)).toBe('      {\n        "a": 1\n      }\n');
    });

    it('keeps every entry when there are several', () => {
        const rendered = jsonEntries([{ a: 1 }, { b: 2 }], 4);

        expect(rendered).toContain('"a": 1');
        expect(rendered).toContain('"b": 2');
        expect(rendered.trimStart().startsWith('[')).toBe(false);
    });

    it('renders an empty list as nothing at all', () => {
        // A section with no routes must contribute no entries, or the join adds a stray comma.
        expect(jsonEntries([], 4).trim()).toBe('');
    });
});

describe('folderName', () => {
    it('title-cases a plain section name', () => {
        expect(folderName({ name: 'products' })).toBe('Products');
    });

    it('title-cases each part of a hyphenated name', () => {
        expect(folderName({ name: 'order-items' })).toBe('Order-Items');
    });

    it('prefers an explicit label', () => {
        expect(folderName({ name: 'account', label: 'Account & Auth' })).toBe('Account & Auth');
    });

    it('leaves an already-capitalised name alone', () => {
        expect(folderName({ name: 'Cart' })).toBe('Cart');
    });
});

describe('bodyText', () => {
    it('pretty-prints a body', () => {
        expect(bodyText({ a: 1 })).toBe('{\n  "a": 1\n}');
    });

    it('distinguishes no body from a null one', () => {
        expect(bodyText(undefined)).toBeUndefined();
        expect(bodyText(null)).toBe('null');
    });
});

describe('baseUrlOf / environmentsOf', () => {
    it('uses the first declared server', () => {
        const context = contextFor({
            paths: {},
            servers: [{ url: 'https://a.test' }, { url: 'https://b.test' }]
        });

        expect(baseUrlOf(context)).toBe('https://a.test');
    });

    it('falls back to the caller default, then to localhost', () => {
        expect(
            baseUrlOf({
                contract: { paths: {} },
                info: { name: 'API', defaultBaseUrl: 'https://fallback.test' },
                generatedAt: 0
            })
        ).toBe('https://fallback.test');

        expect(baseUrlOf(contextFor({ paths: {} }))).toBe('http://localhost:3000');
    });

    it('names each environment after its server description', () => {
        const context = contextFor({
            paths: {},
            servers: [
                { url: 'http://localhost:3000', description: 'Local' },
                { url: 'https://api.example.com', description: 'Production' }
            ]
        });

        expect(environmentsOf(context)).toEqual([
            { name: 'Local', url: 'http://localhost:3000' },
            { name: 'Production', url: 'https://api.example.com' }
        ]);
    });

    it('calls an undescribed server Local', () => {
        const context = contextFor({ paths: {}, servers: [{ url: 'https://a.test' }] });
        expect(environmentsOf(context)[0]!.name).toBe('Local');
    });

    it('invents one environment when the contract declares no servers', () => {
        expect(environmentsOf(contextFor({ paths: {} }))).toEqual([
            { name: 'Local', url: 'http://localhost:3000' }
        ]);
    });
});
