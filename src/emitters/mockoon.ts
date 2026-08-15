/**
 * @file Mockoon — a mock SERVER rather than a client, which changes what belongs in it.
 *
 * Two consequences run through this file. A route answers requests, so a probe (a request you
 * SEND) has nothing to contribute and is filtered out. And a route's value is its declared
 * responses, so an endpoint whose contract declares none produces an empty route — visible in the
 * UI, answering nothing, which is the honest rendering of an undocumented endpoint.
 *
 * Mockoon also needs the same routes TWICE: once in `routes` with their bodies, once in
 * `rootChildren` as bare references fixing the order the UI lists them in. Hence two slices per
 * section where the others produce one.
 */

import { stableUuid } from '../stable.js';
import { jsonEntries, type EmitterContext } from './shared.js';
import type { CollectionRequest } from '../types.js';

/** Mockoon's schema revision. Bumped when Mockoon's own format moves. */
export const MOCKOON_MIGRATION = 33;

/** The port a generated mock server listens on unless the caller names another. */
export const MOCKOON_PORT = 3001;

/**
 * `/products/{id}` as Mockoon writes it: no leading slash, `:param` placeholders.
 *
 * Mutation note: dropping the `^` anchor survives. `replace` takes the first match either way, and
 * a path template always begins with its slash.
 *
 * @param template - the contract's path template
 * @returns the endpoint in Mockoon's form
 */
export const mockoonEndpoint = (template: string): string =>
    template.replace(/^\//, '').replaceAll(/\{(\w+)}/g, ':$1');

/**
 * Drop the probes — a mock server answers requests, it does not send them.
 *
 * Filtered here rather than at the call site so the section list stays identical across all four
 * emitters: every other tool wants the probes, and only this one has a reason not to.
 *
 * @param requests - the section's requests, probes included
 * @returns only those derived from the contract
 */
export const mockoonRoutable = (
    requests: readonly CollectionRequest[]
): readonly CollectionRequest[] => requests.filter((request) => !request.probe);

/**
 * One request, as a Mockoon route.
 *
 * @param request - the tool-neutral request
 * @returns the route, with one response entry per declared response
 */
const mockoonRoute = (request: CollectionRequest): unknown => {
    const identity = `${request.method} ${request.template}`;

    return {
        uuid: stableUuid(identity),
        type: 'http',
        documentation: request.name,
        method: request.method.toLowerCase(),
        endpoint: mockoonEndpoint(request.template),
        responses: request.responses.map((response, index) => ({
            uuid: stableUuid(`${identity} ${response.status}`),
            body: response.body === null ? '' : JSON.stringify(response.body, undefined, 2),
            latency: 0,
            statusCode: response.status,
            label: response.label,
            headers: [{ key: 'Content-Type', value: 'application/json' }],
            bodyType: 'INLINE',
            filePath: '',
            databucketID: '',
            sendFileAsBody: false,
            rules: [],
            rulesOperator: 'OR',
            disableTemplating: false,
            fallbackTo404: false,
            // The first declared response is the one served by default — which, because responses
            // are sorted by status, is the success case rather than whichever error sorted first.
            default: index === 0,
            crudKey: 'id',
            callbacks: []
        })),
        responseMode: null,
        streamingMode: null,
        streamingInterval: 0
    };
};

/**
 * One section's routes, with their bodies.
 *
 * @param requests - the section's requests, probes included and dropped here
 * @returns the route entries, indented to sit inside `"routes": [`
 */
export const mockoonSection = (requests: readonly CollectionRequest[]): string =>
    jsonEntries(
        mockoonRoutable(requests).map((request) => mockoonRoute(request)),
        4
    );

/**
 * The same routes as bare references, which is what fixes their order in Mockoon's UI.
 *
 * @param requests - the section's requests, probes included and dropped here
 * @returns the reference entries, indented to sit inside `"rootChildren": [`
 */
export const mockoonTree = (requests: readonly CollectionRequest[]): string =>
    jsonEntries(
        mockoonRoutable(requests).map((request) => ({
            type: 'route',
            uuid: stableUuid(`${request.method} ${request.template}`)
        })),
        4
    );

/**
 * Everything above the routes: the environment, its port and its migration number.
 *
 * @param context - the contract and the caller's collection info
 * @returns the header, ending with an open `"routes": [`
 */
export const mockoonHeader = (context: EmitterContext): string =>
    JSON.stringify(
        {
            uuid: stableUuid(context.info.name),
            lastMigration: context.info.mockoon?.migration ?? MOCKOON_MIGRATION,
            name: context.info.name,
            endpointPrefix: '',
            latency: 0,
            port: context.info.mockoon?.port ?? MOCKOON_PORT,
            hostname: ''
        },
        undefined,
        2
        // Open `folders` and `routes` by hand: the routes themselves arrive as the sections that
        // follow, so the array cannot be closed here.
    ).replace(/\n}$/, ',\n  "folders": [],\n  "routes": [\n');

/**
 * The seam between the routes and the ordering tree.
 *
 * @returns the text closing `"routes"` and opening `"rootChildren"`
 */
export const mockoonTreeHeader = (): string => '  ],\n  "rootChildren": [\n';

/**
 * Everything below the ordering tree: proxy, TLS and CORS defaults.
 *
 * @returns the footer, closing `"rootChildren"` and the document
 */
export const mockoonFooter = (): string =>
    '  ],\n' +
    JSON.stringify(
        {
            proxyMode: false,
            proxyHost: '',
            proxyRemovePrefix: false,
            tlsOptions: {
                enabled: false,
                type: 'CERT',
                pfxPath: '',
                certPath: '',
                keyPath: '',
                caPath: '',
                passphrase: ''
            },
            cors: true,
            headers: [
                { key: 'Content-Type', value: 'application/json' },
                { key: 'Access-Control-Allow-Origin', value: '*' },
                {
                    key: 'Access-Control-Allow-Methods',
                    value: 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS'
                },
                {
                    key: 'Access-Control-Allow-Headers',
                    value: 'Content-Type, Origin, Accept, Authorization, Content-Length, X-Requested-With, Accept-Language'
                }
            ],
            proxyReqHeaders: [{ key: '', value: '' }],
            proxyResHeaders: [{ key: '', value: '' }],
            data: [],
            callbacks: []
        },
        undefined,
        2
    )
        .replace(/^{\n/, '')
        .replace(/\n}$/, '\n}\n');
