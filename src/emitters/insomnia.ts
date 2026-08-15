/**
 * @file Insomnia, in its own v5 YAML export format (`collection.insomnia.rest/5.0`).
 *
 * Not to be confused with Postman's v2.1 JSON — a different document shape entirely, which is why
 * this package carries both emitters rather than renaming one output. The compatibility runs one
 * way only: Insomnia can import Postman, Postman cannot import Insomnia.
 *
 * `sortKey` is what Insomnia orders by, spaced a thousand apart per section so a request inserted
 * later lands in its own section rather than after the next one.
 */

import { stringify as stringifyYaml } from 'yaml';
import { stableId } from '../stable.js';
import { bodyText, baseUrlOf, folderName, yamlBlock, type EmitterContext } from './shared.js';
import type { CollectionRequest, Section } from '../types.js';

/** How far apart two sections' sort keys sit. Room for a section to grow without colliding. */
export const INSOMNIA_SECTION_STRIDE = 1000;

/**
 * One request, as Insomnia's child shape.
 *
 * @param request - the tool-neutral request
 * @param sortKey - its position, which is what Insomnia orders by
 * @param generatedAt - the fixed `created`/`modified` stamp
 * @returns the child entry, with an id hashed from method and path
 */
const insomniaRequest = (
    request: CollectionRequest,
    sortKey: number,
    generatedAt: number
): unknown => {
    const body = bodyText(request.body);
    const identity = `${request.method} ${request.template}`;

    return {
        url: `{{ _.baseURL }}${request.resolvedPath}${request.query}`,
        name: request.name,
        meta: {
            id: `req_${stableId(identity)}`,
            created: generatedAt,
            modified: generatedAt,
            isPrivate: false,
            description: request.description,
            sortKey
        },
        method: request.method,
        ...(body ? { body: { mimeType: 'application/json', text: body } } : {}),
        headers: [
            ...(body ? [{ name: 'Content-Type', value: 'application/json' }] : []),
            { name: 'Accept', value: 'application/json' },
            ...Object.entries(request.headers ?? {}).map(([name, value]) => ({ name, value }))
        ],
        // An open endpoint still declares the scheme, disabled: Insomnia shows the auth tab either
        // way, and a reader can enable it to check what the endpoint does with a token it did not
        // ask for. It is also the shape the tool's own export writes.
        authentication: request.secured
            ? { type: 'bearer', token: '{{ _.token }}' }
            : { type: 'bearer', disabled: true, token: '' },
        settings: {
            renderRequestBody: true,
            encodeUrl: true,
            followRedirects: 'global',
            cookies: { send: true, store: true },
            rebuildPath: true
        }
    };
};

/**
 * One section, as an Insomnia folder.
 *
 * @param section - the section, which supplies the folder name
 * @param requests - the requests it owns, in order
 * @param sortKey - the folder's own sort key; its children take the next values above it
 * @param generatedAt - the fixed `created`/`modified` stamp
 * @returns the folder's YAML, indented to sit under `collection:`
 */
export const insomniaSection = (
    section: Section,
    requests: readonly CollectionRequest[],
    sortKey: number,
    generatedAt: number
): string =>
    yamlBlock(
        [
            {
                name: folderName(section),
                meta: {
                    id: `fld_${stableId(section.name)}`,
                    created: generatedAt,
                    modified: generatedAt,
                    sortKey,
                    description: ''
                },
                children: requests.map((request, index) =>
                    insomniaRequest(request, sortKey + index + 1, generatedAt)
                )
            }
        ],
        2
    );

/**
 * Everything above the sections: the format marker, the workspace and its id.
 *
 * @param context - the contract and the caller's collection info
 * @returns the header, ending with an open `collection:` for the sections to fill
 */
export const insomniaHeader = (context: EmitterContext): string =>
    stringifyYaml(
        {
            type: 'collection.insomnia.rest/5.0',
            schema_version: '5.1',
            name: context.info.name,
            meta: {
                id: `wrk_${stableId(context.info.name)}`,
                created: context.generatedAt,
                modified: context.generatedAt,
                description: ''
            },
            collection: null
        },
        { lineWidth: 0 }
    ).replace(/collection: null\n$/, 'collection:\n');

/**
 * Everything below the sections: the base environment.
 *
 * @param context - the contract and the caller's collection info
 * @returns the environment block, its token empty on purpose — it is the one value a collection
 *   must not ship, and the login request inside the collection is how you fill it
 */
export const insomniaFooter = (context: EmitterContext): string =>
    stringifyYaml(
        {
            environments: {
                name: 'Base Environment',
                meta: {
                    id: `env_${stableId('base')}`,
                    created: context.generatedAt,
                    modified: context.generatedAt,
                    isPrivate: false
                },
                data: { baseURL: baseUrlOf(context), token: '' }
            }
        },
        { lineWidth: 0 }
    );
