/**
 * Content configuration — analogous to Fumadocs' `source.config.ts`.
 *
 * Now uses real Zod schemas via Standard Schema (defineDocs/defineCollection),
 * which drives: frontmatter validation, typed/promoted SQL columns, and indexes.
 */
import { z } from "zod";

import type { ResolvedCollection } from "./schema/define.ts";
import {
    defineCollection,
    metaSchema,
    pageSchema,
    resolveCollections,
} from "./schema/define.ts";

// Extend the default page schema with extra typed fields (date, tags) to show
// schema-driven columns + indexes.
// `date` may arrive as a JS Date (YAML auto-parses dates) or a string; coerce
// to an ISO date string so it stores in a typed DATE column.
const isoDate = z
    .union([z.string(), z.date()])
    .transform((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v))
    .optional();

const docsSchema = pageSchema.extend({
    date: isoDate,
    tags: z.array(z.string()).optional(),
    draft: z.boolean().optional(),
});

export const collections: ResolvedCollection[] = resolveCollections({
    docs: defineCollection({
        type: "doc",
        dir: "content/docs",
        patterns: ["**/*.{md,mdx}"],
        schema: docsSchema,
        // schema-driven SQL indexes on promoted columns
        indexes: [{ columns: ["date"] }, { columns: ["draft"] }],
    }),
    docsMeta: defineCollection({
        type: "meta",
        dir: "content/docs",
        patterns: ["**/meta.json"],
        schema: metaSchema,
    }),
});

export const DB_PATH = "content.db";
export const ROOT = process.cwd();

/**
 * i18n config (mirrors fumadocs `defineI18n`). `suffix` parser reads the locale
 * from the filename, e.g. `intro.fr.md` → locale "fr", path "intro.md".
 * The default locale has no suffix (e.g. `intro.md`).
 */
export interface I18nConfig {
    defaultLocale: string;
    locales: string[];
    parser: "suffix" | "dir";
}
export const i18n: I18nConfig = {
    defaultLocale: "en",
    locales: ["en", "fr", "zh"],
    parser: "suffix",
};

/** Media library: assets live here and are served from `MEDIA_BASE_URL`. */
export const MEDIA_DIR = "public/media";
export const MEDIA_BASE_URL = "/media";
/** Git path prefix media files are committed under. */
export const PUBLIC_DIR = "public";
