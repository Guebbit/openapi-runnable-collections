/**
 * @file Postman, in Collection Format v2.1.
 *
 * A different document shape from Insomnia's v5 YAML, not a different extension on the same one —
 * which is why this is a fourth emitter rather than a rename. The compatibility runs one way only:
 * Insomnia imports Postman v2.1, Postman does not import Insomnia v5.
 *
 * Postman splits a URL into `raw`, `host`, `path` and `query` and reads the parts rather than the
 * string, so `urlObject` below is not decoration: a `raw` URL alone imports as an unparsed request
 * whose query parameters cannot be toggled in the UI.
 */

import { STATUS_CODES } from 'node:http';
import { stableUuid } from '../stable.js';
import { baseUrlOf, bodyText, folderName, jsonEntries, type EmitterContext } from './shared.js';
import type { CollectionRequest, Section } from '../types.js';

/** The collection-format schema every Postman document declares. */
export const POSTMAN_SCHEMA =
    'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

/**
 * `{{baseUrl}}/cart?x=1` in the four fields Postman actually reads.
 *
 * @param request - the tool-neutral request
 * @returns the url object; `query` is omitted when the request has none
 */
const urlObject = (request: CollectionRequest): unknown => {
    const segments = request.resolvedPath.split('/').filter((segment) => segment.length > 0);
    // Mutation note: dropping the `^` anchor survives — a query string carries exactly one `?`,
    // at the front, so anchored and unanchored strip the same character.
    const query = request.query.replace(/^\?/, '');

    return {
        raw: `{{baseUrl}}${request.resolvedPath}${request.query}`,
        host: ['{{baseUrl}}'],
        path: segments,
        ...(query
            ? {
                  query: query.split('&').map((pair) => {
                      const [key = '', value = ''] = pair.split('=');
                      return { key, value };
                  })
              }
            : {})
    };
};

/**
 * A request body in Postman's raw-JSON shape.
 *
 * @param request - the tool-neutral request
 * @returns the body block, or `undefined` when the request sends none
 */
const postmanBody = (request: CollectionRequest): unknown => {
    const body = bodyText(request.body);
    if (!body) return undefined;

    return { mode: 'raw', raw: body, options: { raw: { language: 'json' } } };
};

/**
 * One request, as a Postman item.
 *
 * @param request - the tool-neutral request
 * @returns the item, with a saved `response` example per declared response
 */
const postmanRequest = (request: CollectionRequest): unknown => {
    const body = postmanBody(request);
    const url = urlObject(request);

    return {
        name: request.name,
        // Derived from method and path like every other id here, so a regenerated collection is
        // byte-identical rather than a wall of new uuids.
        id: stableUuid(`postman ${request.method} ${request.template}`),
        request: {
            method: request.method,
            ...(request.secured
                ? {
                      auth: {
                          type: 'bearer',
                          bearer: [{ key: 'token', value: '{{token}}', type: 'string' }]
                      }
                  }
                : {}),
            header: [
                ...(body ? [{ key: 'Content-Type', value: 'application/json' }] : []),
                { key: 'Accept', value: 'application/json' },
                ...Object.entries(request.headers ?? {}).map(([key, value]) => ({ key, value }))
            ],
            ...(body ? { body } : {}),
            url,
            description: request.description
        },
        response: request.responses.map((response) => ({
            id: stableUuid(`postman ${request.method} ${request.template} ${response.status}`),
            name: `${response.status} Response`,
            originalRequest: {
                method: request.method,
                header: [],
                ...(body ? { body } : {}),
                url
            },
            status: STATUS_CODES[response.status] ?? response.label,
            code: response.status,
            _postman_previewlanguage: 'json',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            cookie: [],
            body: response.body === null ? '' : JSON.stringify(response.body, undefined, 2)
        }))
    };
};

/**
 * One section, as a Postman folder.
 *
 * @param section - the section, which supplies the folder name
 * @param requests - the requests it owns, in order
 * @returns the folder entry, indented to sit inside `"item": [`
 */
export const postmanSection = (section: Section, requests: readonly CollectionRequest[]): string =>
    jsonEntries(
        [
            {
                name: folderName(section),
                id: stableUuid(`postman folder ${section.name}`),
                item: requests.map((request) => postmanRequest(request))
            }
        ],
        4
    );

/**
 * Everything above the sections: the collection id, name and schema.
 *
 * @param context - the contract and the caller's collection info
 * @returns the header, ending with an open `"item": [`
 */
export const postmanHeader = (context: EmitterContext): string =>
    JSON.stringify(
        {
            info: {
                _postman_id: stableUuid(`postman ${context.info.name}`),
                name: context.info.name,
                schema: POSTMAN_SCHEMA
            }
        },
        undefined,
        2
    ).replace(/\n}$/, ',\n  "item": [\n');

/**
 * Everything below the sections: collection-level auth and variables.
 *
 * @param context - the contract and the caller's collection info
 * @returns the footer, closing `"item"` and the document
 */
export const postmanFooter = (context: EmitterContext): string =>
    '  ],\n' +
    JSON.stringify(
        {
            // Declared once at collection level so every request can say `auth: inherit` by simply
            // not overriding it, and so the token lives in one place a reader can fill in.
            auth: {
                type: 'bearer',
                bearer: [{ key: 'token', value: '{{token}}', type: 'string' }]
            },
            variable: [
                { key: 'baseUrl', value: baseUrlOf(context) },
                // Empty on purpose: it is the one value a collection must not ship, and the login
                // request inside the collection is how you fill it.
                { key: 'token', value: '' }
            ]
        },
        undefined,
        2
    )
        .replace(/^{\n/, '')
        .replace(/\n}$/, '\n}\n');
