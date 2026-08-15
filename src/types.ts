/**
 * @file The vocabulary every other module shares: the slice of OpenAPI this reads, the tool-neutral
 * request model the emitters consume, and the configuration a caller supplies.
 *
 * The OpenAPI types are deliberately partial. A full schema model would be a maintenance surface
 * of its own, and nothing here needs the parts it omits — a generator reads paths, parameters,
 * bodies and responses, and treats everything else as opaque.
 *
 * `openapi-types` was considered and rejected: it models 3.0 and 3.1 as separate namespaces and
 * unions every node with `ReferenceObject`, so each read site in `requests.ts` and `values.ts`
 * would need narrowing that this model makes unnecessary — and it was last published in 2023.
 * Nothing is lost by staying partial: `Contract` is structural, so a caller holding an
 * `OpenAPIV3.Document` can pass it straight in.
 */

/** Any value that survives a round trip through JSON — every example this package produces. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/* ────────────────────────────────────────────────────────────────────────────────────────────
 * The contract, as much of it as this reads
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * A JSON Schema node, as much of one as the value resolver reads.
 *
 * The keyword set is the ladder in `values.ts` plus the composition keywords it walks through.
 * Anything else a schema may declare — validation bounds, discriminators, `nullable` — describes
 * what a value must satisfy rather than what one looks like, and produces no example.
 */
export interface Schema {
    /** A local pointer, `#/components/schemas/Product`. Resolved by `dereference`. */
    $ref?: string;
    type?: string;
    format?: string;
    enum?: Json[];
    /** The contract's own example. Nothing overrules it — rung 1 of the ladder. */
    example?: Json;
    default?: Json;
    properties?: Record<string, Schema>;
    required?: string[];
    items?: Schema;
    allOf?: Schema[];
    oneOf?: Schema[];
    anyOf?: Schema[];
    /** Used as the value for a number the caller seeded nothing for, so it satisfies the bound. */
    minimum?: number;
    minItems?: number;
}

/** One path, query, header or cookie parameter. */
export interface Parameter {
    $ref?: string;
    name?: string;
    in?: 'path' | 'query' | 'header' | 'cookie';
    /** Only required query parameters reach the URL — see `queryString` in `requests.ts`. */
    required?: boolean;
    description?: string;
    schema?: Schema;
}

/** One media type's half of a request or response body. Only `application/json` is read. */
export interface MediaType {
    schema?: Schema;
    /** A whole body the contract wrote out. Beats anything synthesised from the schema. */
    example?: Json;
}

/** One declared response, keyed in the operation by its status code. */
export interface ResponseSpec {
    $ref?: string;
    /** What the response means. Becomes the example's label in every tool that shows one. */
    description?: string;
    content?: Record<string, MediaType>;
}

/** One operation on one path — the unit that becomes a request. */
export interface OperationSpec {
    operationId?: string;
    summary?: string;
    description?: string;
    tags?: string[];
    parameters?: Parameter[];
    /** Only its presence is read: a non-empty list means the request sends the collection's token. */
    security?: unknown[];
    requestBody?: { content?: Record<string, MediaType> };
    responses?: Record<string, ResponseSpec>;
}

/** The methods a path item may declare. `head`, `options` and `trace` are not collected. */
export const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/** One of `HTTP_METHODS`. */
export type HttpMethod = (typeof HTTP_METHODS)[number];

/**
 * One path's operations, plus the parameters every one of them shares.
 *
 * Modelled as a mapped type over `HTTP_METHODS` rather than an index signature, so reading
 * `pathItem.get` yields an `OperationSpec` and the traversal in `requests.ts` needs no casts.
 */
export type PathItem = Partial<Record<HttpMethod, OperationSpec>> & {
    parameters?: Parameter[];
};

/**
 * The OpenAPI document, as much of one as this reads.
 *
 * Structural rather than nominal, so a caller holding an `OpenAPIV3.Document` from `openapi-types`
 * can pass it straight in without a cast.
 */
export interface Contract {
    info?: { title?: string; version?: string };
    /** The first one becomes the collection's base URL; every one becomes an environment. */
    servers?: { url: string; description?: string }[];
    /**
     * Optional because `loadSpec` casts a parsed document rather than validating it: a spec with
     * no `paths` at all is malformed, but it reaches this code as a real value and the traversal
     * has to say so rather than crash on it.
     */
    paths?: Record<string, PathItem>;
    components?: {
        schemas?: Record<string, Schema>;
        parameters?: Record<string, Parameter>;
        responses?: Record<string, ResponseSpec>;
    };
}

/* ────────────────────────────────────────────────────────────────────────────────────────────
 * The tool-neutral request model
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/** One declared response, with its example already resolved and enveloped. */
export interface CollectionResponse {
    status: number;
    /** The response's own description, else the standard reason phrase for its status. */
    label: string;
    /** The example body, or `null` when the contract declares no JSON content for it. */
    body: Json;
}

/**
 * One request, in the shape every emitter reads.
 *
 * Tool-neutral on purpose: an emitter turns this into a dialect and never touches the spec, which
 * is what makes a fourth format one new file rather than a fourth traversal of OpenAPI.
 */
export interface CollectionRequest {
    /** The section that owns this request — a module, a tag, whatever the caller grouped by. */
    section: string;
    /** The verb, uppercase, whatever case the contract or the probe wrote it in. */
    method: string;
    /** The contract's path template, `/products/{id}`. */
    template: string;
    /** The template with its parameters filled from the caller's dataset. */
    resolvedPath: string;
    /** `?` and the required query parameters, or an empty string. */
    query: string;
    /** The operation's `summary`, else its `operationId`, else `POST /cart`. */
    name: string;
    /** The operation's `description`, else its `summary`. A probe's is its `why`. */
    description: string;
    /** The operation's own tags. A probe carries the single tag `Probe`. */
    tags: string[];
    /** True when the request sends the collection's token. */
    secured: boolean;
    /** Extra headers a probe asks for; contract-derived requests declare none. */
    headers?: Record<string, string>;
    /** The JSON body, already filled from the caller's dataset. Absent when it sends none. */
    body?: Json;
    /** One example per declared response. Probes have none — see `probes.ts`. */
    responses: CollectionResponse[];
    /**
     * True when this was declared as a probe rather than derived from the contract.
     *
     * Carried explicitly rather than inferred from "has no responses": an operation the contract
     * declares with no responses at all is a real endpoint with a documentation gap, and inferring
     * would silently drop it from the mock server along with the probes.
     */
    probe?: boolean;
}

/* ────────────────────────────────────────────────────────────────────────────────────────────
 * Probes — the requests a contract cannot describe
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * One hand-declared request: an invalid body, a bogus token, a soft-deleted record.
 *
 * A spec describes valid calls and their declared answers, so nothing can derive these. They are
 * the half of a collection that proves the API *rejects* things.
 */
export interface Probe {
    /** What the collection calls it. `Probe: …` by convention, since the tools sort by name. */
    name: string;
    /** Why it exists — becomes the request's description in every tool that has one. */
    why: string;
    method: string;
    /** Path and query. `{{token}}` placeholders resolve against `values.tokens`. */
    path: string;
    /** `bearer` sends the collection's token; omit for an anonymous call. */
    auth?: 'bearer';
    /** Extra headers, on top of the `Content-Type` and `Accept` every request already carries. */
    headers?: Record<string, string>;
    /** The body to send. `{{token}}` placeholders resolve inside its strings too. */
    body?: Json;
}

/* ────────────────────────────────────────────────────────────────────────────────────────────
 * Configuration
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * One group of paths, in the order they should appear.
 *
 * Grouping is an explicit input rather than something inferred, because tags are not reliably the
 * grouping a caller wants: a path may carry a tag that belongs to another group, and one group may
 * span several tags. `sectionsFromTags` builds this from tags for the callers where they do line up.
 */
export interface Section {
    /** The key probes are filed under, and what `sections`/`trees` are keyed by in the result. */
    name: string;
    /** How the tools should label the folder. Defaults to `name`, title-cased. */
    label?: string;
    /** The paths this section owns, in the order the collection should list them. */
    paths: string[];
}

/**
 * Where a concrete, runnable value comes from.
 *
 * This is the part no other generator does. Every field is optional and every one of them replaces
 * a schema-shaped placeholder with something that exists in the dataset the API is seeded with.
 */
export interface ValueSources {
    /** By property name — `productId` → an id the database actually holds. Checked first. */
    byProperty?: Record<string, Json>;
    /** By component schema name — `Product` → the whole record, field by field. */
    byEntity?: Record<string, Record<string, Json>>;
    /** By operation — `'POST /account/login'` → a body the schema alone cannot get right. */
    byOperation?: Record<string, Json>;
    /** By schema `format` — `email`, `password`, `date-time`, `uri`. Merged over the defaults. */
    byFormat?: Record<string, Json>;
    /** A path parameter's value, given its name and the template it appears in. */
    pathParam?: (name: string, template: string) => Json | undefined;
    /** What `{{name}}` resolves to inside a probe. An unknown token is an error, never a literal. */
    tokens?: Record<string, string>;
}

/** What the generated documents are called, and where they point. */
export interface CollectionInfo {
    /** The collection's name, in every tool that shows one. */
    name: string;
    /** Fallback when the contract declares no `servers`. */
    defaultBaseUrl?: string;
    /**
     * Settings only Mockoon has, kept out of the tool-neutral fields above.
     *
     * A mock server has a port and a schema revision; a client collection has neither. Nesting
     * them means a caller emitting Postman alone never reads a field that cannot apply to it.
     */
    mockoon?: {
        /** The port the mock server listens on. */
        port?: number;
        /** Mockoon's schema revision. Bump when Mockoon's own format moves. */
        migration?: number;
    };
}

/** Every dialect this package emits, and the default `targets`. */
export const COLLECTION_TOOLS = ['bruno', 'insomnia', 'mockoon', 'postman'] as const;

/** One of `COLLECTION_TOOLS`. */
export type CollectionTool = (typeof COLLECTION_TOOLS)[number];

/** Everything `generateCollections` reads. Only `spec`, `sections` and `collection` are required. */
export interface GenerateOptions {
    /** The bundled OpenAPI document, already parsed. See `loadSpec` for the file case. */
    spec: Contract;
    /** The groups, in the order the collections should list them. */
    sections: Section[];
    /** Probes per section name. A section with none is the normal case. */
    probes?: Record<string, Probe[]>;
    /** Where runnable values come from. Omitted, every example is a schema-shaped placeholder. */
    values?: ValueSources;
    /** The collection's name, and the settings that are not the contract's to state. */
    collection: CollectionInfo;
    /** Which dialects to emit. Defaults to all four. */
    targets?: readonly CollectionTool[];
    /**
     * The timestamp written into every `created`/`modified` field.
     *
     * Fixed by default, and that is the point: Insomnia and Mockoon key everything by id and date,
     * so a live clock would rewrite every line of every collection on every run and a diff would
     * never again show what changed.
     */
    generatedAt?: number;
    /**
     * Fill in the envelope fields a schema cannot get right, per response.
     *
     * The default restates the HTTP status into a numeric `status` property and the response's own
     * description into a string `message`, when the body declares them. A body that declares
     * neither is returned untouched, so an API with no envelope needs no configuration.
     */
    envelope?: (body: Json, status: number, label: string) => Json;
}

/** The text that wraps a tool's section slices, for callers reassembling a document themselves. */
export interface Scaffolding {
    /** Everything above the first section. */
    header: string;
    /** Everything below the last one. */
    footer: string;
    /** Sits between the routes and the footer. Mockoon only — see `GenerateResult.trees`. */
    treeHeader?: string;
}

/**
 * Everything a run produces.
 *
 * Both shapes are always returned, because they answer different questions. `bundles` is the
 * document you import into the tool. `sections` and `scaffolding` are the same content sliced for
 * concatenation, for callers that commit one fragment per module — and `bundles` is exactly their
 * concatenation, so adopting either is not a decision about output.
 */
export interface GenerateResult {
    /** Tool → the whole importable document. */
    bundles: Partial<Record<CollectionTool, string>>;
    /** Tool → section name → that section's slice of the document. */
    sections: Partial<Record<CollectionTool, Record<string, string>>>;
    /** Section name → its slice of Mockoon's `rootChildren` ordering tree. */
    trees: Record<string, string>;
    /** Tool → the header, footer and (Mockoon only) tree header that wrap the sections. */
    scaffolding: Partial<Record<CollectionTool, Scaffolding>>;
    /** The tool-neutral model the emitters read, for callers that want to inspect or count it. */
    requests: CollectionRequest[];
}
