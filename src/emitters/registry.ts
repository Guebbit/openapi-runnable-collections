/**
 * @file Every dialect this package emits, declared as data.
 *
 * The assembler in `../index.ts` reads this table and nothing else — it never names a tool. Adding
 * a fifth format is one new file beside this one and one entry here; nothing that already works
 * gets edited, which is the only version of "extensible" worth the word.
 *
 * The arrow functions are adapters, not logic: each unpacks a `SectionEntry` into the arguments
 * its emitter already takes, so no emitter has to know the shape the assembler iterates.
 */

import type { CollectionTool } from '../types.js';
import { concatSlices, joinEntries, type Emitter } from './shared.js';
import { brunoFooter, brunoHeader, brunoSection } from './bruno.js';
import {
    INSOMNIA_SECTION_STRIDE,
    insomniaFooter,
    insomniaHeader,
    insomniaSection
} from './insomnia.js';
import {
    mockoonFooter,
    mockoonHeader,
    mockoonSection,
    mockoonTree,
    mockoonTreeHeader
} from './mockoon.js';
import { postmanFooter, postmanHeader, postmanSection } from './postman.js';

/** Tool → the three pieces of its document and the rule for joining them. */
export const EMITTERS: Record<CollectionTool, Emitter> = {
    bruno: {
        header: brunoHeader,
        section: ({ section, index, requests }) => brunoSection(section, requests, index + 1),
        footer: brunoFooter,
        join: concatSlices
    },

    insomnia: {
        header: insomniaHeader,
        section: ({ section, index, requests }, context) =>
            insomniaSection(
                section,
                requests,
                index * INSOMNIA_SECTION_STRIDE,
                context.generatedAt
            ),
        footer: insomniaFooter,
        join: concatSlices
    },

    mockoon: {
        header: mockoonHeader,
        section: ({ requests }) => mockoonSection(requests),
        footer: mockoonFooter,
        join: joinEntries,
        tree: {
            header: mockoonTreeHeader,
            section: ({ requests }) => mockoonTree(requests)
        }
    },

    postman: {
        header: postmanHeader,
        section: ({ section, requests }) => postmanSection(section, requests),
        footer: postmanFooter,
        join: joinEntries
    }
};
