/**
 * @file Bruno, in its single-document `opencollection` format.
 *
 * Bruno's other shape is a folder of `.bru` files, one per request. This emits the single YAML
 * document instead: one file to commit, one to diff, one to assert against a fresh generation —
 * none of which a folder of hundreds of files gives you.
 *
 * Bruno is also the only one of the four that renders a declared response as a first-class
 * `examples` entry, so a reader sees what an endpoint should answer without sending anything. A
 * probe declares none, and that absence is the point — see `probes.ts`.
 */

import { stringify as stringifyYaml } from 'yaml';
import { STATUS_CODES } from 'node:http';
import { bodyText, environmentsOf, folderName, yamlBlock, type EmitterContext } from './shared.js';
import type { CollectionRequest, Section } from '../types.js';

/**
 * One request, as Bruno's item shape.
 *
 * @param request - the tool-neutral request
 * @param sequence - its position in the folder, which is what Bruno orders by
 * @returns the item, carrying an `examples` entry per declared response
 */
const brunoRequest = (request: CollectionRequest, sequence: number): unknown => {
    const url = `{{baseUrl}}${request.resolvedPath}${request.query}`;
    const body = bodyText(request.body);

    return {
        info: {
            name: request.name,
            type: 'http',
            seq: sequence,
            ...(request.tags.length > 0 ? { tags: request.tags } : {})
        },
        http: {
            method: request.method,
            url,
            ...(body ? { body: { type: 'json', data: body } } : {}),
            ...(request.headers
                ? {
                      headers: Object.entries(request.headers).map(([name, value]) => ({
                          name,
                          value
                      }))
                  }
                : {}),
            ...(request.secured ? { auth: { type: 'bearer', token: '{{token}}' } } : {})
        },
        settings: {
            encodeUrl: true,
            timeout: 0,
            followRedirects: true,
            maxRedirects: 5
        },
        ...(request.responses.length === 0
            ? {}
            : {
                  examples: request.responses.map((response) => ({
                      name: `${response.status} Response`,
                      description: response.label,
                      request: {
                          url,
                          method: request.method,
                          ...(body ? { body: { type: 'json', data: body } } : {})
                      },
                      response: {
                          status: response.status,
                          statusText: STATUS_CODES[response.status] ?? '',
                          headers: [{ name: 'Content-Type', value: 'application/json' }],
                          ...(response.body === null
                              ? {}
                              : {
                                    body: {
                                        type: 'json',
                                        data: JSON.stringify(response.body, undefined, 2)
                                    }
                                })
                      }
                  }))
              })
    };
};

/**
 * One section, as a Bruno folder.
 *
 * @param section - the section, which supplies the folder name
 * @param requests - the requests it owns, in order
 * @param sequence - the folder's position in the collection
 * @returns the folder's YAML, indented to sit under `items:`
 */
export const brunoSection = (
    section: Section,
    requests: readonly CollectionRequest[],
    sequence: number
): string =>
    yamlBlock(
        [
            {
                info: { name: folderName(section), type: 'folder', seq: sequence },
                // `inherit` rather than a repeated bearer block: the collection declares the token
                // once, and a request that needs none says so by overriding.
                request: { auth: 'inherit' },
                items: requests.map((request, index) => brunoRequest(request, index + 1))
            }
        ],
        2
    );

/**
 * Everything above the sections: the format marker, the name and the environments.
 *
 * @param context - the contract and the caller's collection info
 * @returns the header, ending with an open `items:` for the sections to fill
 */
export const brunoHeader = (context: EmitterContext): string =>
    stringifyYaml(
        {
            opencollection: '1.0.0',
            info: { name: context.info.name },
            config: {
                environments: environmentsOf(context).map((environment) => ({
                    name: environment.name,
                    variables: [{ name: 'baseUrl', value: environment.url }]
                }))
            },
            items: null
        },
        { lineWidth: 0 }
        // `items:` with nothing after it — the sections that follow supply the list, and YAML has
        // no way to write "a key whose value starts on the next line" without a placeholder.
    ).replace(/items: null\n$/, 'items:\n');

/**
 * Everything below the sections.
 *
 * @returns the closing `bundled: true`, which is how Bruno knows this is one document rather than
 *   the folder-per-request layout
 */
export const brunoFooter = (): string => stringifyYaml({ bundled: true }, { lineWidth: 0 });
