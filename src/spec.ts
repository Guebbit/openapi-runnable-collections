/**
 * @file Reading the contract, and the two things every caller needs from it.
 *
 * `$ref` resolution is local-only on purpose: this reads a BUNDLED document, where a remote
 * pointer cannot occur. Work from a multi-file spec by bundling it first — `@redocly/cli` or your
 * own concatenation — rather than growing a fetcher here.
 */

import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { HTTP_METHODS, type Contract, type HttpMethod, type Section } from './types.js';

/**
 * Read and parse an OpenAPI document.
 *
 * YAML and JSON both, since YAML is a superset of JSON.
 *
 * @param file - path to the bundled spec
 * @returns the parsed contract
 */
export const loadSpec = (file: string): Contract =>
    parseYaml(readFileSync(file, 'utf8')) as Contract;

/**
 * Is this path-item key an HTTP method rather than `parameters`, `summary` or an extension?
 *
 * @param key - a key of a path item
 * @returns true, narrowing the key to `HttpMethod`
 */
export const isMethod = (key: string): key is HttpMethod =>
    (HTTP_METHODS as readonly string[]).includes(key);

/**
 * Split a JSON Pointer into steps, decoding RFC 6901's escapes: `~1` is `/` and `~0` is `~`.
 *
 * Mutation note: dropping the `^` anchor from the `#/` strip survives. Every pointer this reads is
 * local and has exactly one `#/`, at the start, so anchored and unanchored agree.
 *
 * @param reference - a local pointer such as `#/components/schemas/Product`
 * @returns the path segments, unescaped
 */
const pointerSegments = (reference: string): string[] =>
    reference
        .replace(/^#\//, '')
        .split('/')
        .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));

/**
 * Follow a local `#/components/...` pointer, through as many aliases as it takes.
 *
 * A component may itself be a `$ref` — an alias to an alias is legal, and generated specs do emit
 * them — so this loops. It loops rather than recurses so a cycle reports itself instead of
 * exhausting the stack.
 *
 * @param contract - the document the pointer resolves against
 * @param node - a node that may carry a `$ref`
 * @returns the node itself when it has no `$ref`, else what it points at
 * @throws if the pointer resolves to itself, or points nowhere in this spec
 */
export const dereference = <T>(contract: Contract, node: T & { $ref?: string }): T => {
    const seen = new Set<string>();
    let current = node;

    while (current.$ref) {
        const reference = current.$ref;
        if (seen.has(reference))
            throw new Error(`[collections] the $ref ${reference} resolves to itself.`);
        seen.add(reference);

        let resolved: unknown = contract;
        for (const segment of pointerSegments(reference)) {
            if (resolved === null || typeof resolved !== 'object')
                throw new Error(`[collections] the $ref ${reference} points nowhere in this spec.`);
            resolved = (resolved as Record<string, unknown>)[segment];
        }
        if (resolved === undefined)
            throw new Error(`[collections] the $ref ${reference} points nowhere in this spec.`);

        current = resolved as T & { $ref?: string };
    }

    return current;
};

/**
 * Build sections from the operations' own tags, for callers whose tags ARE their grouping.
 *
 * Worth knowing before reaching for it: often they are not. A path may carry a tag belonging to
 * another group, and one group may span several tags — in which case pass `sections` explicitly.
 *
 * @param contract - the document to read paths and tags from
 * @param order - tags to emit first, in this order; anything unlisted is appended alphabetically,
 *   so a new endpoint appears rather than vanishing
 * @returns one section per tag, each holding the paths that carry it
 */
export const sectionsFromTags = (contract: Contract, order: string[] = []): Section[] => {
    const byTag = new Map<string, string[]>();

    for (const [template, pathItem] of Object.entries(contract.paths ?? {})) {
        const tags = new Set<string>();

        for (const method of Object.keys(pathItem).filter(isMethod))
            for (const tag of pathItem[method]?.tags ?? ['untagged']) tags.add(tag);

        for (const tag of tags) byTag.set(tag, [...(byTag.get(tag) ?? []), template]);
    }

    const listed = order.filter((tag) => byTag.has(tag));
    const rest = [...byTag.keys()].filter((tag) => !order.includes(tag)).toSorted();

    // Every name here came out of `byTag`, so the lookup cannot miss.
    return [...listed, ...rest].map((name) => ({ name, paths: byTag.get(name)! }));
};
