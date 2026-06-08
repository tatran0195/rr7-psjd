/**
 * Build-time indexer (Bun).
 *
 * Reuses Fumadocs' PARSERS without its CODEGEN. Walks content dirs, parses each
 * file to MDAST + TOC + structured data, validates frontmatter, and upserts into
 * SQLite. Two properties keep build memory ~constant in content size (the OOM fix):
 *
 *   1. Chunked processing (CHUNK files in flight at once), like
 *      @fumadocs/local-md's storage.ts (CHUNK_SIZE = 100).
 *   2. We store the MDAST tree, NOT a compiled JS module — content never enters
 *      a bundler module graph.
 *
 * Incremental: a file is reparsed only when (mtime, content_hash) changed.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { Glob } from "bun";

import type { DbApi } from "./db.ts";
import { parseContent } from "./parse.ts";
import type { ResolvedCollection } from "./schema/define.ts";
import { toColumnValue } from "./schema/sql.ts";
import { validate } from "./schema/standard.ts";

const CHUNK = 100;

export interface IndexOptions {
    root: string;
    collections: ResolvedCollection[];
    /** force reparse even if unchanged */
    force?: boolean;
    onProgress?: (info: {
        collection: string;
        done: number;
        total: number;
    }) => void;
    /** optional media library scan */
    media?: { dir: string; baseUrl: string };
    /** optional i18n: parse locale from file paths */
    i18n?: import("./config.ts").I18nConfig;
}

export interface IndexResult {
    scanned: number;
    upserted: number;
    skipped: number;
    deleted: number;
    media?: { upserted: number; deleted: number };
    durationMs: number;
}

function idOf(collection: string, relPath: string): string {
    return `${collection}:${relPath}`;
}

function defaultPatterns(type: ResolvedCollection["type"]): string[] {
    return type === "doc" ? ["**/*.{md,mdx}"] : ["**/*.{json,yaml,yml}"];
}

async function hashOf(content: string): Promise<string> {
    const hasher = new Bun.CryptoHasher("md5");
    hasher.update(content);
    return hasher.digest("hex");
}

export async function index(
    api: DbApi,
    options: IndexOptions,
): Promise<IndexResult> {
    const start = performance.now();
    let scanned = 0;
    let upserted = 0;
    let skipped = 0;

    const seen = new Set<string>();

    // Ensure schema-driven columns + indexes exist for every collection.
    for (const col of options.collections) {
        api.ensureCollectionColumns(col.fields);
        api.ensureCollectionIndexes(col.name, col.indexes ?? [], col.fields);
    }

    for (const col of options.collections) {
        const dir = path.resolve(options.root, col.dir);
        const patterns = col.patterns ?? defaultPatterns(col.type);

        // collect matching files
        const files: string[] = [];
        for (const pattern of patterns) {
            const glob = new Glob(pattern);
            for await (const f of glob.scan({ cwd: dir })) files.push(f);
        }

        let done = 0;
        // chunked → bound peak memory regardless of total file count
        for (let i = 0; i < files.length; i += CHUNK) {
            const slice = files.slice(i, i + CHUNK);
            // transaction per chunk for throughput
            const tx = api.db.transaction(
                (results: Awaited<ReturnType<typeof buildOne>>[]) => {
                    for (const r of results) {
                        if (!r) continue;
                        if (r.kind === "skip") {
                            skipped++;
                            continue;
                        }
                        api.upsertFile(r.row, r.promoted);
                        if (r.section) {
                            api.indexSections(
                                r.row.collection,
                                r.section.page,
                                r.section.mdast,
                            );
                        }
                        upserted++;
                    }
                },
            );

            const built = await Promise.all(
                slice.map((rel) => {
                    seen.add(idOf(col.name, rel));
                    return buildOne(
                        api,
                        dir,
                        col,
                        rel,
                        options.force ?? false,
                        options.i18n,
                    );
                }),
            );
            scanned += slice.length;
            tx(built);

            done += slice.length;
            options.onProgress?.({
                collection: col.name,
                done,
                total: files.length,
            });
        }
    }

    // prune deleted files (present in DB, absent on disk)
    let deleted = 0;
    for (const id of api.listIds()) {
        if (!seen.has(id)) {
            api.deleteFile(id);
            deleted++;
        }
    }

    // optional media library scan
    let media: IndexResult["media"];
    if (options.media) {
        const { indexMedia } = await import("./media.ts");
        media = await indexMedia(api.media, {
            dir: path.resolve(options.root, options.media.dir),
            baseUrl: options.media.baseUrl,
        });
    }

    return {
        scanned,
        upserted,
        skipped,
        deleted,
        media,
        durationMs: performance.now() - start,
    };
}

type BuildOne =
    | { kind: "skip" }
    | {
          kind: "upsert";
          row: Parameters<DbApi["upsertFile"]>[0];
          /** promoted typed columns derived from the schema */
          promoted: Record<string, string | number | null>;
          /** present for page docs: section-search input */
          section?: {
              page: { path: string; title: string; description?: string };
              mdast: import("mdast").Root;
          };
      };

/** Compute promoted column values (typed) from validated data + schema fields. */
function promotedValues(
    col: ResolvedCollection,
    data: Record<string, unknown>,
): Record<string, string | number | null> {
    const out: Record<string, string | number | null> = {};
    for (const f of col.fields) {
        out[f.name] = toColumnValue(f, data[f.name]);
    }
    return out;
}

async function buildOne(
    api: DbApi,
    dir: string,
    col: ResolvedCollection,
    rel: string,
    force: boolean,
    i18nConfig?: import("./config.ts").I18nConfig,
): Promise<BuildOne | undefined> {
    const abs = path.join(dir, rel);
    const id = idOf(col.name, rel);
    // i18n: derive locale + base path (slugs/section ids come from base path so
    // a page shares slugs across locales). The DB id stays the on-disk path.
    let locale: string | null = null;
    let basePath = rel;
    if (i18nConfig) {
        const { parseLocale } = await import("./i18n.ts");
        const parsed = parseLocale(rel, i18nConfig);
        locale = parsed.locale;
        basePath = parsed.basePath;
    }
    try {
        const stat = await fs.stat(abs);
        const raw = await fs.readFile(abs, "utf8");
        const hash = await hashOf(raw);

        if (!force) {
            const prev = api.getFileMeta(id);
            if (
                prev &&
                prev.mtime_ms === stat.mtimeMs &&
                prev.content_hash === hash
            ) {
                return { kind: "skip" };
            }
        }

        if (col.type === "meta") {
            const data = rel.endsWith(".json")
                ? JSON.parse(raw)
                : parseYamlish(raw);
            const validated = col.schema
                ? validate(col.schema, data, rel)
                : data;
            return {
                kind: "upsert",
                promoted: promotedValues(
                    col,
                    validated as Record<string, unknown>,
                ),
                row: {
                    id,
                    collection: col.name,
                    type: "meta",
                    path: basePath,
                    abs_path: abs,
                    slugs: null,
                    locale,
                    frontmatter: JSON.stringify(validated),
                    content_md: null,
                    mdast: null,
                    toc: null,
                    structured: null,
                    compiled: null,
                    mtime_ms: stat.mtimeMs,
                    content_hash: hash,
                    updated_at: Date.now(),
                },
            };
        }

        // doc
        const parsed = parseContent(raw);
        const validatedFm = (
            col.schema
                ? validate(col.schema, parsed.frontmatter, rel)
                : parsed.frontmatter
        ) as Record<string, unknown>;
        const slugs = computeSlugs(basePath);
        // section ids are scoped by locale so per-locale sections don't collide
        const sectionPath = locale ? `${locale}:${basePath}` : basePath;

        return {
            kind: "upsert",
            promoted: promotedValues(col, validatedFm),
            row: {
                id,
                collection: col.name,
                type: "page",
                path: basePath,
                abs_path: abs,
                slugs: JSON.stringify(slugs),
                locale,
                frontmatter: JSON.stringify(validatedFm),
                content_md: parsed.content,
                mdast: JSON.stringify(parsed.mdast),
                toc: JSON.stringify(parsed.toc),
                structured: JSON.stringify(parsed.structured),
                compiled: null,
                mtime_ms: stat.mtimeMs,
                content_hash: hash,
                updated_at: Date.now(),
            },
            section: {
                page: {
                    path: sectionPath,
                    title: String(validatedFm.title ?? ""),
                    description: String(validatedFm.description ?? ""),
                },
                mdast: parsed.mdast,
            },
        };
    } catch (e) {
        console.error(`  ✗ error parsing ${rel}:`, (e as Error).message);
        return undefined;
    }
}

/** Fumadocs-style slug derivation: drop extension, index→parent, split on '/'. */
export function computeSlugs(relPath: string): string[] {
    const p = relPath.replace(/\.(md|mdx)$/i, "");
    const parts = p.split("/").filter(Boolean);
    if (parts[parts.length - 1] === "index") parts.pop();
    return parts;
}

/** Tiny YAML-ish parser for meta files in this prototype (json is preferred). */
function parseYamlish(raw: string): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const line of raw.split("\n")) {
        const m = line.match(/^([\w-]+):\s*(.*)$/);
        if (m) {
            let v: unknown = m[2].trim();
            if (v === "true") v = true;
            else if (v === "false") v = false;
            else if (/^\d+$/.test(v as string)) v = Number(v);
            else if ((v as string).startsWith("[")) {
                try {
                    v = JSON.parse((v as string).replace(/'/g, '"'));
                } catch {
                    /* keep string */
                }
            }
            out[m[1]] = v;
        }
    }
    return out;
}
