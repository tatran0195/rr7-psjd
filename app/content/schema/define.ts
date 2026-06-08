/**
 * Collection definitions — fumadocs-style `defineCollection`/`defineDocs`, with
 * Zod (Standard Schema) validation and nuxt/content-style schema-driven indexes.
 *
 * - frontmatter is validated via Standard Schema (any vendor)
 * - promoted fields get typed SQL columns (see ./sql.ts)
 * - `indexes` declare extra SQL indexes on those columns
 */
import { z } from "zod";

import { deriveFields, type FieldDef } from "./sql.ts";
import type { AnySchema } from "./standard.ts";

export type CollectionType = "doc" | "meta";

export interface CollectionIndex {
    columns: string[];
    unique?: boolean;
    name?: string;
}

export interface DefineCollectionOptions {
    type: CollectionType;
    /** content dir (relative to project root) */
    dir: string;
    /** glob patterns; default depends on type */
    patterns?: string[];
    /** Zod/Standard schema for frontmatter (doc) or data (meta) */
    schema?: AnySchema;
    /** extra SQL indexes on promoted columns */
    indexes?: CollectionIndex[];
}

export interface ResolvedCollection extends DefineCollectionOptions {
    name: string;
    /** typed columns derived from schema (for promoted fields) */
    fields: FieldDef[];
}

/** Default page/frontmatter schema (mirrors fumadocs source/schema). */
export const pageSchema = z.object({
    title: z.string(),
    description: z.string().optional(),
    icon: z.string().optional(),
});

/** Default meta schema (mirrors fumadocs meta.json shape). */
export const metaSchema = z.object({
    title: z.string().optional(),
    icon: z.string().optional(),
    root: z.boolean().optional(),
    pages: z.array(z.string()).optional(),
    defaultOpen: z.boolean().optional(),
});

export function defineCollection(
    options: DefineCollectionOptions,
): DefineCollectionOptions {
    return options;
}

/**
 * Convenience for a docs source: a `doc` collection + a `meta` collection over
 * the same directory (mirrors fumadocs `defineDocs`).
 */
export function defineDocs(config: {
    dir: string;
    docs?: Partial<DefineCollectionOptions>;
    meta?: Partial<DefineCollectionOptions>;
}): { docs: DefineCollectionOptions; meta: DefineCollectionOptions } {
    return {
        docs: defineCollection({
            type: "doc",
            dir: config.dir,
            patterns: ["**/*.{md,mdx}"],
            schema: pageSchema,
            ...config.docs,
        }),
        meta: defineCollection({
            type: "meta",
            dir: config.dir,
            patterns: ["**/meta.json"],
            schema: metaSchema,
            ...config.meta,
        }),
    };
}

/** Resolve a named map of collection definitions into ResolvedCollection[]. */
export function resolveCollections(
    defs: Record<string, DefineCollectionOptions>,
): ResolvedCollection[] {
    const out: ResolvedCollection[] = [];
    for (const [name, def] of Object.entries(defs)) {
        if (!/^[a-z_]\w*$/i.test(name)) {
            throw new Error(
                `Invalid collection name "${name}" (must be a valid identifier).`,
            );
        }
        out.push({
            ...def,
            name,
            fields: def.schema ? deriveFields(def.schema) : [],
        });
    }
    return out;
}
