/**
 * @file Turning a schema into a value someone can actually send.
 *
 * This is the difference the package exists for. Other converters produce
 * `{"productId": "", "quantity": 0}` — a request you have to fix before it does anything. Given
 * the dataset the API is seeded with, this produces one that runs.
 *
 * The ladder, most specific first. First match wins:
 *
 *   1. the schema's `example`, then its `default` — the contract said so; nothing overrules it
 *   2. `byEntity`, for a `$ref` naming a component — the whole seeded record
 *   3. `byProperty`, for a leaf named `productId` — a real id, not a shaped placeholder
 *   4. `byFormat`, for `email` / `date-time` / `uri` — plausible, and stable across runs
 *   5. the type's own shape — last resort, and reads as a placeholder because it is one
 *
 * A library like `openapi-sampler` covers rung 5 and nothing above it: none offer a hook for the
 * caller's dataset, which is rungs 2–4 and the whole reason this package exists.
 */

import { dereference } from './spec.js';
import type { Contract, Json, Schema, ValueSources } from './types.js';

/**
 * Formats that resolve the same way for everyone.
 *
 * The timestamp is fixed rather than `now`: a live clock would rewrite every example on every run.
 * `email` and `password` are deliberately absent — a working credential is the caller's dataset,
 * and inventing one produces a login that fails.
 */
export const DEFAULT_FORMATS: Record<string, Json> = {
    'date-time': '2026-01-01T00:00:00.000Z',
    uri: 'https://example.com'
};

/** Every resolver a run needs, with the caller's sources merged over the defaults. */
export interface Resolver {
    /** By property name — rung 4 of the ladder. */
    byProperty: Record<string, Json>;
    /** By component schema name — rung 3. */
    byEntity: Record<string, Record<string, Json>>;
    /** By `'VERB /path'` — outside the ladder; replaces a whole request body. */
    byOperation: Record<string, Json>;
    /** By schema `format` — rung 5, and the caller's entries merged over `DEFAULT_FORMATS`. */
    byFormat: Record<string, Json>;
    /**
     * Left undeclared when the caller gave none, rather than defaulted to a function that always
     * returns `undefined` — the call site already handles the miss.
     */
    pathParam?: (name: string, template: string) => Json | undefined;
    /** What `{{name}}` resolves to inside a probe. An unknown token is an error, never a literal. */
    tokens: Record<string, string>;
}

/**
 * Fill every source a run reads, so nothing downstream has to check for absence.
 *
 * @param values - the caller's sources, every field optional
 * @returns the same sources with defaults applied; `byFormat` merged over `DEFAULT_FORMATS`
 */
export const resolverFrom = (values: ValueSources = {}): Resolver => ({
    byProperty: values.byProperty ?? {},
    byEntity: values.byEntity ?? {},
    byOperation: values.byOperation ?? {},
    byFormat: { ...DEFAULT_FORMATS, ...values.byFormat },
    pathParam: values.pathParam,
    tokens: values.tokens ?? {}
});

/**
 * A resolved value as it appears inside a URL.
 *
 * Scalars go in verbatim. An object or array cannot be a path segment, but a caller can hand one
 * over by mistake — and `[object Object]` in a URL names nothing, where JSON at least says what
 * arrived.
 *
 * @param value - a resolved value
 * @returns its text form
 */
export const asText = (value: Json): string =>
    typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);

/**
 * A scalar for a schema that named no example and matched no source — rung 5 of the ladder.
 *
 * @param schema - the dereferenced schema
 * @param resolver - supplies `byFormat`
 * @returns the first enum member, else a value of the schema's type
 */
export const scalarFor = (schema: Schema, resolver: Resolver): Json => {
    if (schema.enum?.length) return schema.enum[0]!;

    switch (schema.type) {
        case 'integer':
        case 'number': {
            return schema.minimum ?? 1;
        }
        case 'boolean': {
            return true;
        }
        default: {
            return resolver.byFormat[schema.format ?? ''] ?? 'string';
        }
    }
};

/**
 * A concrete example for a schema — the ladder in the file header, applied.
 *
 * @param contract - the document `$ref`s resolve against
 * @param resolver - where seeded values come from
 * @param rawSchema - the schema, possibly a `$ref`; `undefined` yields `null`
 * @param propertyName - the property this schema sits under, which is what `byProperty` keys on
 * @param seen - `$ref`s already open on this branch, breaking cycles; an entity that embeds itself
 *   would otherwise recurse until the stack gives out
 * @returns a value of the schema's shape, filled from the caller's dataset wherever one matched
 */
export const exampleFor = (
    contract: Contract,
    resolver: Resolver,
    rawSchema: Schema | undefined,
    propertyName = '',
    seen: ReadonlySet<string> = new Set()
): Json => {
    if (!rawSchema) return null;

    const reference = rawSchema.$ref;
    if (reference && seen.has(reference)) return null;
    const nextSeen = reference ? new Set([...seen, reference]) : seen;

    const schema = dereference(contract, rawSchema);
    // The component's own name, which is what `byEntity` is keyed by: the last segment of
    // `#/components/schemas/Product`.
    const entity = reference
        ? resolver.byEntity[reference.slice(reference.lastIndexOf('/') + 1)]
        : undefined;

    if (schema.example !== undefined) return schema.example;
    if (schema.default !== undefined) return schema.default;

    // A seeded entity supplies the fields it knows; the schema still decides which fields exist, so
    // a property the contract drops stops appearing here on the next run.
    if (entity && schema.properties)
        return Object.fromEntries(
            Object.entries(schema.properties).map(([name, property]) => [
                name,
                name in entity
                    ? entity[name]!
                    : exampleFor(contract, resolver, property, name, nextSeen)
            ])
        );

    // A leaf only. An object or an array named `productId` is a shape, not the id itself, and the
    // branches below are what fill it.
    const seeded = resolver.byProperty[propertyName];
    if (seeded !== undefined && !schema.properties && !schema.items) return seeded;

    if (schema.allOf)
        return Object.assign(
            {},
            ...schema.allOf.map((part) =>
                exampleFor(contract, resolver, part, propertyName, nextSeen)
            )
        ) as Json;

    const variant = schema.oneOf?.[0] ?? schema.anyOf?.[0];
    if (variant) return exampleFor(contract, resolver, variant, propertyName, nextSeen);

    if (schema.properties)
        return Object.fromEntries(
            Object.entries(schema.properties).map(([name, property]) => [
                name,
                exampleFor(contract, resolver, property, name, nextSeen)
            ])
        );

    if (schema.items) return [exampleFor(contract, resolver, schema.items, propertyName, nextSeen)];

    return scalarFor(schema, resolver);
};

/**
 * Fill in the envelope fields a schema alone cannot get right.
 *
 * An API wrapping every response in `{ success, status, message, … }` repeats the HTTP code in
 * `status` and summarises the outcome in `message`. A schema-shaped example puts the type's
 * placeholder in both — a 404 body claiming `"status": 1`, exactly the plausible-looking wrong
 * value someone copies into a test.
 *
 * @param body - the example body, envelope and all
 * @param status - the real HTTP status
 * @param label - the response's own description
 * @returns the body with `status` and `message` restated; untouched when it declares neither, so
 *   an API with no envelope pays nothing
 */
export const defaultEnvelope = (body: Json, status: number, label: string): Json => {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;

    return {
        ...body,
        ...('status' in body && typeof body.status === 'number' ? { status } : {}),
        ...('message' in body && typeof body.message === 'string' ? { message: label } : {})
    };
};
