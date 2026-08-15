/**
 * @file The package entry point: generate runnable API client collections from an OpenAPI document.
 *
 * **What this does that a format converter does not.** Every converter can turn a schema into
 * `{"productId": "", "quantity": 0}` — a request whoever opens the collection has to fix first.
 * Given the dataset the API is seeded with, this produces one that RUNS.
 *
 * **Probes.** A spec declares valid calls and their declared answers. The requests that prove the
 * API REJECTS things are declared per section and emitted alongside — see `probes.ts`.
 *
 * **Two output shapes, one content.** `bundles` is the document you import. `sections` and
 * `scaffolding` are the same content sliced per section, for repos committing one fragment per
 * module. `bundles` is exactly their concatenation, asserted by the test suite.
 *
 * **Determinism is the point.** Ids are hashed from method and path, timestamps are a fixed
 * instant, so a regenerated collection is byte-identical unless the contract moved — which is what
 * lets a repo commit its collections and assert in CI that they match a fresh run.
 */

import { buildRequests } from './requests.js';
import { defaultEnvelope, resolverFrom } from './values.js';
import { DEFAULT_GENERATED_AT } from './stable.js';
import { EMITTERS } from './emitters/registry.js';
import type { EmitterContext, SectionEntry } from './emitters/shared.js';
import { COLLECTION_TOOLS, type GenerateOptions, type GenerateResult } from './types.js';

export * from './types.js';
export { loadSpec, sectionsFromTags, dereference } from './spec.js';
export { loadProbes, loadProbeSections, applyTokens, applyTokensDeep } from './probes.js';
export { DEFAULT_FORMATS, defaultEnvelope, exampleFor, scalarFor } from './values.js';
export { stableId, stableUuid, DEFAULT_GENERATED_AT } from './stable.js';

/**
 * Slices keyed by the section that produced them.
 *
 * @param entries - the sections, in document order
 * @param slices - their rendered text, in the same order
 * @returns section name → its slice
 */
const bySection = (
    entries: readonly SectionEntry[],
    slices: readonly string[]
): Record<string, string> =>
    Object.fromEntries(entries.map((entry, index) => [entry.section.name, slices[index]!]));

/**
 * Generate every requested dialect from one contract.
 *
 * @param options - the spec, the sections, and optionally probes, values, targets, `generatedAt`
 *   and an `envelope`; see `GenerateOptions`
 * @returns the bundles, the per-section slices, Mockoon's ordering trees, the scaffolding that
 *   wraps the slices, and the tool-neutral request list itself
 * @throws if probes name a section that does not exist, or a section lists a path the contract
 *   does not declare
 */
export const generateCollections = ({
    spec,
    sections,
    probes = {},
    values = {},
    collection,
    targets = COLLECTION_TOOLS,
    generatedAt = DEFAULT_GENERATED_AT,
    envelope = defaultEnvelope
}: GenerateOptions): GenerateResult => {
    const declared = new Set(sections.map((section) => section.name));
    const unknown = Object.keys(probes).filter((name) => !declared.has(name));
    if (unknown.length > 0)
        throw new Error(
            `[collections] probes were given for sections that do not exist: ${unknown.join(', ')}\n` +
                `  Known sections: ${[...declared].join(', ') || '(none)'}`
        );

    const context: EmitterContext = { contract: spec, info: collection, generatedAt };
    const resolver = resolverFrom(values);
    const requests = buildRequests({ contract: spec, sections, resolver, probes, envelope });

    /*
     * Section, position and own requests carried together rather than looked up again.
     *
     * A `Map<name, requests>` would need a fallback at every read for a key that cannot be
     * missing, and a fallback that cannot fire is a branch nothing can ever test.
     */
    const entries: SectionEntry[] = sections.map((section, index) => ({
        section,
        index,
        requests: requests.filter((request) => request.section === section.name)
    }));

    const result: GenerateResult = {
        bundles: {},
        sections: {},
        trees: {},
        scaffolding: {},
        requests
    };

    for (const tool of targets) {
        const emitter = EMITTERS[tool];
        const slices = entries.map((entry) => emitter.section(entry, context));
        const header = emitter.header(context);
        const footer = emitter.footer(context);

        result.sections[tool] = bySection(entries, slices);
        result.scaffolding[tool] = { header, footer };
        result.bundles[tool] = header + emitter.join(slices) + footer;

        const { tree } = emitter;
        if (!tree) continue;

        // Mockoon's second pass: the same routes as bare references, fixing the order its UI
        // lists them in. It sits between the routes and the footer, hence the extra scaffolding.
        const treeSlices = entries.map((entry) => tree.section(entry));
        const treeHeader = tree.header();

        result.trees = bySection(entries, treeSlices);
        result.scaffolding[tool] = { header, treeHeader, footer };
        result.bundles[tool] =
            header + emitter.join(slices) + treeHeader + emitter.join(treeSlices) + footer;
    }

    return result;
};
