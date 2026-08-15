/**
 * @file The contract, flattened into one tool-neutral list of requests.
 *
 * Everything tool-specific happens downstream of this file. An emitter reads a `CollectionRequest`
 * and writes a dialect; it never reads the spec. That is what makes a fourth tool cost one emitter
 * rather than a fourth traversal of OpenAPI, and what keeps the four dialects from drifting apart.
 */

import { STATUS_CODES } from 'node:http';
import { dereference, isMethod } from './spec.js';
import { asText, exampleFor, type Resolver } from './values.js';
import { probeRequests } from './probes.js';
import type {
    CollectionRequest,
    CollectionResponse,
    Contract,
    HttpMethod,
    Json,
    OperationSpec,
    Parameter,
    PathItem,
    Probe,
    Section
} from './types.js';

/**
 * What the collection calls a request.
 *
 * `summary` first because it is the sentence a human wrote for a human. `operationId` is the
 * fallback rather than the default: it reads as an identifier because it is one.
 *
 * @param operation - the operation as the contract declares it
 * @param method - the verb, uppercase
 * @param template - the path template
 * @returns the summary, else the operationId, else `POST /cart`
 */
const requestName = (operation: OperationSpec, method: string, template: string): string =>
    operation.summary ?? operation.operationId ?? `${method} ${template}`;

/**
 * A path parameter's value.
 *
 * @param resolver - where seeded values come from
 * @param name - the parameter's name
 * @param template - the path it appears in, so a caller can decide per endpoint
 * @returns the caller's `pathParam`, else `byProperty`, else the literal `example`
 */
const pathParameterValue = (resolver: Resolver, name: string, template: string): string =>
    asText(resolver.pathParam?.(name, template) ?? resolver.byProperty[name] ?? 'example');

/**
 * `?page=1&limit=20` from the REQUIRED query parameters.
 *
 * Only the required ones: an optional parameter included by default is a filter nobody asked for,
 * and the first thing a reader has to delete.
 *
 * @param contract - the document `$ref`s resolve against
 * @param resolver - where seeded values come from
 * @param parameters - every parameter in scope, path-level and operation-level
 * @returns the query string with its `?`, or an empty string when nothing is required
 */
const queryString = (
    contract: Contract,
    resolver: Resolver,
    parameters: readonly Parameter[]
): string => {
    const required = parameters.filter(
        (parameter) => parameter.in === 'query' && parameter.required
    );
    if (required.length === 0) return '';

    const pairs = required.map((parameter) => {
        const name = parameter.name ?? '';
        return `${name}=${asText(exampleFor(contract, resolver, parameter.schema, name))}`;
    });

    return `?${pairs.join('&')}`;
};

/**
 * One example per declared response.
 *
 * @param contract - the document `$ref`s resolve against
 * @param resolver - where seeded values come from
 * @param operation - the operation whose responses to read
 * @param envelope - fixes the fields a schema cannot get right
 * @returns the responses, lowest status first — so the success case sorts before the errors, which
 *   is what Mockoon then serves by default
 */
const responsesOf = (
    contract: Contract,
    resolver: Resolver,
    operation: OperationSpec,
    envelope: BuildOptions['envelope']
): CollectionResponse[] =>
    Object.entries(operation.responses ?? {})
        .map(([code, rawResponse]) => {
            const response = dereference(contract, rawResponse);
            const content = response.content?.['application/json'];
            const status = Number(code);
            const label = response.description ?? STATUS_CODES[status] ?? String(status);
            const body = content
                ? (content.example ?? exampleFor(contract, resolver, content.schema))
                : null;

            return { status, label, body: envelope(body, status, label) };
        })
        .toSorted((left, right) => left.status - right.status);

/** Everything `buildRequests` reads. Every field is resolved by the time it gets here. */
export interface BuildOptions {
    /** The bundled document, which `$ref`s resolve against. */
    contract: Contract;
    /** The groups, in the order the collection should list them. */
    sections: Section[];
    /** Where seeded values come from, defaults already applied. */
    resolver: Resolver;
    /** Probes per section name, already checked. */
    probes: Record<string, Probe[]>;
    /** Fixes the envelope fields a schema cannot get right, per response. */
    envelope: (body: Json, status: number, label: string) => Json;
}

/**
 * One operation, as the tool-neutral request every emitter reads.
 *
 * @param options - the contract, resolver and envelope
 * @param section - the section that owns this path
 * @param template - the path template
 * @param shared - the path item's own parameters, which apply to every method under it
 * @param method - the verb
 * @param operation - the operation as the contract declares it
 * @returns the request, with its path resolved and its body filled from the dataset
 */
const operationRequest = (
    { contract, resolver, envelope }: BuildOptions,
    section: Section,
    template: string,
    shared: readonly Parameter[],
    method: HttpMethod,
    operation: OperationSpec
): CollectionRequest => {
    const verb = method.toUpperCase();
    const parameters = [...shared, ...(operation.parameters ?? [])].map((parameter) =>
        dereference(contract, parameter)
    );

    const jsonBody = operation.requestBody?.content?.['application/json'];
    const override = resolver.byOperation[`${verb} ${template}`];

    return {
        section: section.name,
        method: verb,
        template,
        resolvedPath: template.replaceAll(/\{(\w+)}/g, (_match, name: string) =>
            pathParameterValue(resolver, name, template)
        ),
        query: queryString(contract, resolver, parameters),
        name: requestName(operation, verb, template),
        // `description` first, then `summary`: the name already carries the summary, and repeating
        // it as the description leaves every request in the collection described by its own title.
        description: operation.description ?? operation.summary ?? '',
        tags: operation.tags ?? [],
        secured: (operation.security?.length ?? 0) > 0,
        body: jsonBody
            ? (override ?? jsonBody.example ?? exampleFor(contract, resolver, jsonBody.schema))
            : undefined,
        responses: responsesOf(contract, resolver, operation, envelope)
    };
};

/**
 * Every operation the contract declares, in section order, with each section's probes after it.
 *
 * @param options - the contract, sections, resolver, probes and envelope
 * @returns the flat request list every emitter reads
 * @throws if a section lists a path the contract does not declare. An error rather than a skip:
 *   it means the grouping and the document disagree, and the collection would come out quietly
 *   short a request — the failure this package exists to prevent
 */
export const buildRequests = (options: BuildOptions): CollectionRequest[] =>
    options.sections.flatMap((section) => [
        ...section.paths.flatMap((template) => {
            const pathItem: PathItem | undefined = options.contract.paths?.[template];
            if (!pathItem)
                throw new Error(
                    `[collections] ${template} is listed under the "${section.name}" section but is ` +
                        `not in the contract.\n  Re-bundle the spec, or correct the grouping.`
                );

            const shared = pathItem.parameters ?? [];

            // Keyed off the document's own order rather than a canonical one, so the collection
            // lists a path's methods the way its author wrote them.
            return Object.keys(pathItem)
                .filter(isMethod)
                .map((method) =>
                    operationRequest(options, section, template, shared, method, pathItem[method]!)
                );
        }),
        ...probeRequests(section.name, options.probes[section.name] ?? [], options.resolver)
    ]);
