/**
 * @file What every emitter needs, and nothing any one of them owns.
 *
 * The indentation helpers exist because a section is a SLICE of a document, not a document. It is
 * emitted already indented to the depth it will sit at, so assembling a bundle stays string
 * concatenation and never a parse — the only way a generated collection can be committed beside a
 * hand-maintained header without the two normalising each other.
 */

import { stringify as stringifyYaml } from 'yaml';
import type { CollectionInfo, CollectionRequest, Contract, Json, Section } from '../types.js';

/** Everything an emitter reads that is not the requests themselves. */
export interface EmitterContext {
    /** The bundled document, read for its `servers` and nothing else at this depth. */
    contract: Contract;
    /** The collection's name, and the settings that are not the contract's to state. */
    info: CollectionInfo;
    /** The `created`/`modified` stamp every id-keyed tool writes. Fixed, so diffs stay honest. */
    generatedAt: number;
}

/** One section and the requests it owns, with the position that fixes its order in the document. */
export interface SectionEntry {
    /** The section as the caller declared it — its name, its label, its paths. */
    section: Section;
    /** Its position in the document, counted from zero. Sort keys and sequences derive from it. */
    index: number;
    /** Its own requests, contract-derived and probes alike, in order. */
    requests: readonly CollectionRequest[];
}

/**
 * One output dialect: the three pieces every document is made of, plus the rule for joining them.
 *
 * Declaring a tool as data rather than as a branch in the assembler is what keeps a fifth format to
 * one new file — the assembler in `../index.ts` reads this interface and knows nothing else.
 */
export interface Emitter {
    /** Everything above the first section, ending with the container the sections fill. */
    header: (context: EmitterContext) => string;
    /** A section's slice, already indented to the depth it will sit at in the finished document. */
    section: (entry: SectionEntry, context: EmitterContext) => string;
    /** Everything below the last section, closing what the header opened. */
    footer: (context: EmitterContext) => string;
    /** How the slices concatenate — see `concatSlices` and `joinEntries`. */
    join: (slices: readonly string[]) => string;
    /**
     * Mockoon alone lists its routes twice: once with their bodies, once as bare references fixing
     * the order its UI shows them in. Every other tool leaves this undeclared.
     */
    tree?: {
        header: () => string;
        section: (entry: SectionEntry) => string;
    };
}

/**
 * YAML slices, concatenated verbatim — a YAML list needs nothing between its entries.
 *
 * @param slices - the sections' text, in document order
 * @returns the slices joined
 */
export const concatSlices = (slices: readonly string[]): string => slices.join('');

/**
 * JSON slices, joined as the entries of one array.
 *
 * The comma goes BETWEEN entries and not after the last, which is a property of the join rather
 * than of any slice — so a slice never has to know whether it happens to be last. An empty slice is
 * dropped rather than joined as nothing: a section contributing no entries would otherwise put a
 * comma beside nothing, and the document would not parse.
 *
 * @param slices - the sections' text, in document order
 * @returns the slices joined, or an empty string when none has content
 */
export const joinEntries = (slices: readonly string[]): string => {
    const present = slices.map((slice) => slice.trimEnd()).filter((slice) => slice.length > 0);
    return present.length === 0 ? '' : present.join(',\n') + '\n';
};

/**
 * The base URL a collection points at.
 *
 * @param context - the contract and the caller's collection info
 * @returns the contract's first server, else the caller's fallback, else `http://localhost:3000`
 */
export const baseUrlOf = (context: EmitterContext): string =>
    context.contract.servers?.[0]?.url ?? context.info.defaultBaseUrl ?? 'http://localhost:3000';

/**
 * Every environment the contract's `servers` describes.
 *
 * @param context - the contract and the caller's collection info
 * @returns one entry per server, or a single `Local` built from `baseUrlOf`
 */
export const environmentsOf = (context: EmitterContext): { name: string; url: string }[] => {
    const servers = context.contract.servers ?? [];
    if (servers.length === 0) return [{ name: 'Local', url: baseUrlOf(context) }];

    return servers.map((server) => ({ name: server.description ?? 'Local', url: server.url }));
};

/**
 * Shift every non-empty line right.
 *
 * Blank lines are left bare — trailing whitespace on an empty line is noise in a diff.
 *
 * @param text - the block to indent
 * @param spaces - how far to shift
 * @returns the indented text
 */
export const indent = (text: string, spaces: number): string =>
    text
        .split('\n')
        .map((line) => (line.length > 0 ? ' '.repeat(spaces) + line : line))
        .join('\n');

/**
 * A value as an indented YAML block.
 *
 * @param value - what to render
 * @param spaces - the depth it will sit at
 * @returns the YAML, indented, ending in exactly one newline
 */
export const yamlBlock = (value: unknown, spaces: number): string =>
    indent(stringifyYaml(value, { lineWidth: 0 }).trimEnd(), spaces) + '\n';

/**
 * A value as an indented JSON block.
 *
 * Mutation note: `trimEnd` mutated to `trim` survives. `JSON.stringify` never emits leading
 * whitespace, so the two are the same call here.
 *
 * @param value - what to render
 * @param spaces - the depth it will sit at
 * @returns the JSON, indented, ending in exactly one newline
 */
export const jsonBlock = (value: unknown, spaces: number): string =>
    indent(JSON.stringify(value, undefined, 2).trimEnd(), spaces) + '\n';

/**
 * A JSON array rendered as its ENTRIES, without the enclosing brackets.
 *
 * A section of a JSON document is a run of array entries: the brackets belong to the header and
 * footer, and a section carrying its own would nest an array on concatenation. Each entry is
 * indented two past the array's depth — exactly where `JSON.stringify` would have put it.
 *
 * @param value - the entries to render
 * @param spaces - the array's own depth
 * @returns the entries, comma-separated; an empty string for an empty list, never `[]`, since a
 *   section contributing no text is what keeps the joining comma from sitting beside nothing
 */
export const jsonEntries = (value: readonly unknown[], spaces: number): string =>
    value.length === 0
        ? ''
        : value
              .map((entry) => indent(JSON.stringify(entry, undefined, 2), spaces + 2))
              .join(',\n') + '\n';

/**
 * How the tools label a folder.
 *
 * The separator is kept — `order-items` becomes `Order-Items`, not `OrderItems`. A folder name is
 * read by a person, and dropping the hyphen runs two words together.
 *
 * @param section - the section, which may carry an explicit `label`
 * @returns the label, else the name title-cased
 */
export const folderName = (section: { name: string; label?: string }): string =>
    section.label ??
    section.name.replaceAll(
        /(^|-)([a-z])/g,
        (_match, lead: string, letter: string) => lead + letter.toUpperCase()
    );

/**
 * A request body as the text every emitter embeds.
 *
 * Mutation note: dropping the `undefined` guard survives, and is meant to — `JSON.stringify`
 * already returns `undefined` for `undefined`. The guard states the intent at the type level; the
 * behaviour is the same either way.
 *
 * @param body - the request body, or `undefined` when there is none
 * @returns the pretty-printed JSON, or `undefined`
 */
export const bodyText = (body: Json | undefined): string | undefined =>
    body === undefined ? undefined : JSON.stringify(body, undefined, 2);
