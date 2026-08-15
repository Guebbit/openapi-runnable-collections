/**
 * @file Identifiers derived from what they identify, rather than generated fresh.
 *
 * Insomnia, Mockoon and Postman key everything by id. Random ids would rewrite every line of every
 * collection on every run, so a diff would never again show what actually changed. Hashing the
 * method and path instead makes generation a pure function of the contract — the property that
 * lets a repo commit its collections and assert in CI that they match a fresh run.
 *
 * `uuid`'s v5 does the same job. Rejected for costing a runtime dependency to replace ten lines,
 * and for changing every id in every generated document — handing every user a one-time full diff.
 */

import { createHash } from 'node:crypto';

/**
 * A hex id derived from a seed.
 *
 * @param seed - what the id identifies, such as `POST /cart`
 * @returns 32 hex characters, the length the tools' own ids use
 */
export const stableId = (seed: string): string =>
    createHash('sha1').update(seed).digest('hex').slice(0, 32);

/**
 * A v4-shaped uuid whose bits come from the seed.
 *
 * The version and variant nibbles are pinned so the string passes a uuid check; everything else is
 * the hash. Mockoon and Postman validate the shape, not the entropy.
 *
 * @param seed - what the id identifies, such as `POST /cart`
 * @returns a uuid-shaped string, identical for an identical seed
 */
export const stableUuid = (seed: string): string => {
    const hex = stableId(seed);

    return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        `4${hex.slice(13, 16)}`,
        `8${hex.slice(17, 20)}`,
        hex.slice(20, 32)
    ].join('-');
};

/**
 * The default `created`/`modified` stamp: one fixed instant, so timestamps never churn a diff.
 *
 * Callers that want a real clock pass `generatedAt`, and give up reproducibility knowingly.
 */
export const DEFAULT_GENERATED_AT = Date.UTC(2026, 0, 1);
