/**
 * @file Probes — the half of a collection a contract cannot describe.
 *
 * A spec declares valid calls and their declared answers. The requests that prove the API REJECTS
 * things — an invalid body, a bogus token, a soft-deleted record — have no home in it, so they are
 * declared per section and folded into the same request model the emitters already read. Nothing
 * downstream has to know a request is a probe.
 *
 * A probe refers to seeded records as `{{seedProductId}}` rather than pasting an id, so it cannot
 * drift from the dataset it probes. An unknown token is an error, never a literal: a probe sending
 * the string `{{seedProductId}}` tests nothing, and looks like it works.
 *
 * The syntax is Mustache's, the behaviour deliberately is not. Mustache escapes for HTML and
 * renders an unknown key as empty — the opposite of what a probe needs on both counts. So this
 * stays eight lines rather than a dependency configured out of its own defaults.
 */

import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import type { Resolver } from './values.js';
import type { CollectionRequest, Json, Probe } from './types.js';

/** The fields a probe cannot be read without. Everything else is optional by design. */
const REQUIRED = ['name', 'why', 'method', 'path'] as const;

/**
 * Check one entry, naming where it came from.
 *
 * Probes are hand-written — that is the point of them — so a malformed one is the expected
 * mistake. Caught here it names the file and position; caught nowhere it surfaces much later as a
 * request with `undefined` in its path, saying nothing about which file to open.
 *
 * @param value - one parsed YAML entry
 * @param where - how to name it in an error, such as `cart/probes.yml #2`
 * @returns the same value, typed as a `Probe`
 * @throws if it is not a mapping, lacks a required field, has a blank `why`, or declares an `auth`
 *   other than `bearer`
 */
const checkProbe = (value: unknown, where: string): Probe => {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        throw new Error(`[collections] ${where} is not a probe: expected a mapping of fields.`);

    const probe = value as Record<string, unknown>;

    const missing = REQUIRED.filter((field) => typeof probe[field] !== 'string');
    if (missing.length > 0)
        throw new Error(
            `[collections] ${where} is missing: ${missing.join(', ')}.\n` +
                `  Every probe declares a name, a why, a method and a path.`
        );

    // `why` is the field with no equivalent in any collection tool, and the only part of a probe
    // that took a decision. An empty one passes the type check and documents nothing.
    if ((probe.why as string).trim().length === 0)
        throw new Error(
            `[collections] ${where} has an empty why.\n` +
                `  A probe's why is what it proves — it becomes the request's description.`
        );

    if (probe.auth !== undefined && probe.auth !== 'bearer')
        throw new Error(
            `[collections] ${where} declares auth: ${JSON.stringify(probe.auth)}.\n` +
                `  The only value is 'bearer'; omit it for an anonymous call.`
        );

    return probe as unknown as Probe;
};

/**
 * Check a whole list.
 *
 * @param value - what parsed where a list was expected
 * @param where - how to name the list in an error; each entry appends its position
 * @returns the checked probes
 * @throws if the value is not a list, or any entry fails `checkProbe`
 */
const checkProbes = (value: unknown, where: string): Probe[] => {
    if (!Array.isArray(value)) throw new Error(`[collections] ${where} is not a list of probes.`);

    // Counting from one, as the file reads.
    return value.map((entry, index) => checkProbe(entry, `${where} #${index + 1}`));
};

/**
 * Parse a YAML file.
 *
 * @param file - path to read
 * @returns the parsed document; `null` for an empty file, which every caller defaults away
 */
const readYaml = (file: string): unknown => parseYaml(readFileSync(file, 'utf8'));

/**
 * Read one section's probe file.
 *
 * @param file - path to a YAML file holding a bare list
 * @returns the probes it declares; an empty or absent list is the normal case
 * @throws if the document is not a list, or any probe is malformed
 */
export const loadProbes = (file: string): Probe[] => checkProbes(readYaml(file) ?? [], file);

/**
 * Read several sections' probes out of one file, keyed by section name.
 *
 * The same probes `loadProbes` reads, in the shape `generateCollections` takes them, for repos
 * keeping them in one place. A repo filing them per module builds the same object from several
 * `loadProbes` calls; neither layout is preferred and the probes are identical either way.
 *
 * ```yaml
 * cart:
 *   - name: 'Probe: a quantity the schema forbids'
 *     …
 * ```
 *
 * @param file - path to a YAML file whose keys are section names
 * @returns section name → its probes, ready to pass as `probes`
 * @throws if the document is not a map, or any probe is malformed
 */
export const loadProbeSections = (file: string): Record<string, Probe[]> => {
    const document = readYaml(file) ?? {};

    if (typeof document !== 'object' || Array.isArray(document))
        throw new Error(
            `[collections] ${file} is not a map of sections.\n` +
                `  Expected 'section-name:' keys, each holding a list. ` +
                `A file holding one bare list is what loadProbes reads.`
        );

    return Object.fromEntries(
        Object.entries(document).map(([section, probes]) => [
            section,
            checkProbes(probes, `${file} → ${section}`)
        ])
    );
};

/**
 * Replace every `{{token}}` in a string.
 *
 * @param text - a probe's path, or a string inside its body
 * @param tokens - the caller's `values.tokens`
 * @returns the text with every token substituted
 * @throws on a token the caller never defined, rather than sending the placeholder
 */
export const applyTokens = (text: string, tokens: Record<string, string>): string =>
    text.replaceAll(/{{(\w+)}}/g, (_match, token: string) => {
        if (!(token in tokens))
            throw new Error(
                `[collections] probe refers to {{${token}}}, which is not a known token.\n` +
                    `  Known: ${Object.keys(tokens).join(', ') || '(none declared)'}`
            );
        return tokens[token]!;
    });

/**
 * The same, through a whole JSON body.
 *
 * @param value - any JSON value; only its strings are touched
 * @param tokens - the caller's `values.tokens`
 * @returns the value with every token substituted
 * @throws on a token the caller never defined
 */
export const applyTokensDeep = (value: Json, tokens: Record<string, string>): Json => {
    if (typeof value === 'string') return applyTokens(value, tokens);
    if (Array.isArray(value)) return value.map((item) => applyTokensDeep(item, tokens));
    if (value && typeof value === 'object')
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, applyTokensDeep(item, tokens)])
        );
    return value;
};

/**
 * A section's probes, as requests the emitters can treat like any other.
 *
 * @param section - the section that owns them
 * @param probes - the probes it declares
 * @param resolver - supplies the tokens
 * @returns one request per probe, tagged `Probe` and carrying no `responses` — a probe exists to
 *   show what the API does with an input nobody described, and inventing the answer here would
 *   defeat sending it
 */
export const probeRequests = (
    section: string,
    probes: readonly Probe[],
    resolver: Resolver
): CollectionRequest[] =>
    probes.map((probe) => {
        // `split` always yields at least one element, so the path is never absent; only the query
        // half can be, which is the one that carries a default.
        const [pathOnly, query = ''] = applyTokens(probe.path, resolver.tokens).split('?') as [
            string,
            string?
        ];

        return {
            section,
            method: probe.method.toUpperCase(),
            template: probe.path,
            resolvedPath: pathOnly,
            query: query && `?${query}`,
            name: probe.name,
            description: probe.why,
            tags: ['Probe'],
            secured: probe.auth === 'bearer',
            headers: probe.headers,
            body:
                probe.body === undefined ? undefined : applyTokensDeep(probe.body, resolver.tokens),
            responses: [],
            probe: true
        };
    });
