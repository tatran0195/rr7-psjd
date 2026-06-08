/**
 * Shared types for the prototype.
 *
 * These mirror the Fumadocs integration contract from
 * `packages/core/src/source/source.ts`:
 *
 *   StaticSource  = { files: VirtualFile[] }
 *   DynamicSource = { files: () => Awaitable<VirtualFile[]>; configure?(...) }
 *   VirtualFile   = VirtualPage | VirtualMeta
 *
 * Our `sqliteSource()` returns a DynamicSource, so the unchanged Fumadocs
 * `loader()` can consume it with zero per-page bundler imports.
 */

export type Awaitable<T> = T | Promise<T>;

export interface TOCItem {
    title: string;
    url: string; // anchor, e.g. "#getting-started"
    depth: number;
}

export interface StructuredData {
    /** headings for jump-to + search weighting */
    headings: { id: string; content: string }[];
    /** content chunks for full-text search */
    contents: { heading: string | undefined; content: string }[];
}

export interface PageData {
    title?: string;
    description?: string;
    icon?: string;
    [key: string]: unknown;
    // In Fumadocs these may be thunks; we expose lazy loaders for body/toc/search.
}

export interface MetaData {
    title?: string;
    icon?: string;
    root?: boolean;
    pages?: string[];
    defaultOpen?: boolean;
    [key: string]: unknown;
}

export interface VirtualPage {
    type: "page";
    path: string;
    absolutePath?: string;
    slugs?: string[];
    data: PageData & {
        /** lazy: pull TOC from SQLite only when needed */
        toc?: () => Awaitable<TOCItem[]>;
        /** lazy: pull search index from SQLite only when needed */
        structuredData?: () => Awaitable<StructuredData>;
        /** lazy: render body on demand — NEVER bundled */
        body?: () => Awaitable<RenderedBody>;
    };
}

export interface VirtualMeta {
    type: "meta";
    path: string;
    absolutePath?: string;
    data: MetaData;
}

export type VirtualFile = VirtualPage | VirtualMeta;

export interface StaticSource {
    files: VirtualFile[];
}

export interface DynamicSource {
    files: () => Awaitable<VirtualFile[]>;
}

/** Result of rendering a stored MDAST body. */
export interface RenderedBody {
    /** HTML rendered from the stored MDAST (stand-in for React in this prototype) */
    html: string;
    toc: TOCItem[];
}

// ---- collection config (mirrors fumadocs `defineCollection`) ----

/** @deprecated superseded by Standard Schema validators in `src/schema/`. */
export type SchemaValidator<T> = (value: unknown) => T; // throws on invalid

export interface CollectionConfig {
    name: string;
    /** content dir relative to project root */
    dir: string;
    /** glob patterns; default depends on type */
    patterns?: string[];
    type: "doc" | "meta";
    /** optional frontmatter/meta validation */
    schema?: SchemaValidator<Record<string, unknown>>;
}
