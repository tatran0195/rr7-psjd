/**
 * SQLite layer (Bun-native `bun:sqlite`).
 *
 * Schema mirrors §4.2 of the analysis doc. Markdown bodies are stored as MDAST
 * (the canonical interchange tree) + raw markdown, NOT compiled JS. `compiled`
 * is an optional lazy cache filled on first render.
 *
 * FTS5 powers search (replaces holding an Orama index in the JS bundle).
 */

import type { Root } from "mdast";

import { createMediaApi } from "./media.ts";
import type { CollectionIndex } from "./schema/define.ts";
import type { FieldDef } from "./schema/sql.ts";
import type { SearchOptions, SearchResult } from "./search.ts";
import {
    clearPageSections,
    createFtsTable,
    search as ftsSearch,
    indexPageSections,
} from "./search.ts";
import { openDatabase, type SqliteDatabase } from "./sqlite-driver.ts";

/** Promoted schema columns are stored with this prefix to avoid collisions. */
export const FIELD_PREFIX = "f_";
const SQLITE_TYPE: Record<FieldDef["sqlType"], string> = {
    TEXT: "TEXT",
    INTEGER: "INTEGER",
    REAL: "REAL",
    BOOLEAN: "INTEGER",
    DATE: "TEXT",
    DATETIME: "TEXT",
    JSON: "TEXT",
};

export interface FileRow {
    id: string;
    collection: string;
    type: "page" | "meta";
    path: string;
    abs_path: string;
    slugs: string | null;
    locale: string | null;
    frontmatter: string;
    content_md: string | null;
    mdast: string | null;
    toc: string | null;
    structured: string | null;
    compiled: string | null;
    mtime_ms: number;
    content_hash: string;
    updated_at: number;
}

export function openDb(path: string): SqliteDatabase {
    const db = openDatabase(path);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    migrate(db);
    return db;
}

function migrate(db: SqliteDatabase): void {
    db.exec(`
    CREATE TABLE IF NOT EXISTS files (
      id            TEXT PRIMARY KEY,
      collection    TEXT NOT NULL,
      type          TEXT NOT NULL,
      path          TEXT NOT NULL,
      abs_path      TEXT NOT NULL,
      slugs         TEXT,
      locale        TEXT,
      frontmatter   TEXT NOT NULL,
      content_md    TEXT,
      mdast         TEXT,
      toc           TEXT,
      structured    TEXT,
      compiled      TEXT,
      mtime_ms      INTEGER NOT NULL,
      content_hash  TEXT NOT NULL,
      updated_at    INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_files_collection ON files(collection, type);
    CREATE INDEX IF NOT EXISTS idx_files_path       ON files(collection, path);

    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
  `);
    // Section-based weighted FTS5 (adapted from nuxt/content). See src/search.ts.
    createFtsTable(db);
}

export interface QueryFilter {
    field: string;
    op:
        | "="
        | "!="
        | ">"
        | ">="
        | "<"
        | "<="
        | "LIKE"
        | "IS NULL"
        | "IS NOT NULL";
    value?: string | number | boolean | null;
}
export interface QueryOptions {
    collection: string;
    where?: QueryFilter[];
    orderBy?: { field: string; dir?: "ASC" | "DESC" };
    limit?: number;
    offset?: number;
}

export interface DbApi {
    db: SqliteDatabase;
    getFileMeta(id: string): { mtime_ms: number; content_hash: string } | null;
    /** Add promoted typed columns for a collection's schema fields (idempotent). */
    ensureCollectionColumns(fields: FieldDef[]): void;
    /** Create schema-driven indexes on promoted columns (idempotent). */
    ensureCollectionIndexes(
        name: string,
        indexes: CollectionIndex[],
        fields: FieldDef[],
    ): void;
    upsertFile(
        row: FileRow,
        promoted?: Record<string, string | number | null>,
    ): void;
    /** Typed query over promoted columns (uses indexes). Returns FileRows. */
    query(opts: QueryOptions): FileRow[];
    /** Index a page's heading-split sections into the FTS table. */
    indexSections(
        collection: string,
        page: { path: string; title: string; description?: string },
        mdast: Root,
    ): void;
    /** Remove a page's sections from the FTS table. */
    clearSections(collection: string, pagePath: string): void;
    deleteFile(id: string): void;
    listIds(collection?: string): string[];
    listPages(collection: string): FileRow[];
    /**
     * Pages for a locale, with fallback to the default locale for missing
     * translations (a page in `locale` shadows the default by `path`).
     */
    listPagesForLocale(
        collection: string,
        locale: string,
        defaultLocale: string,
    ): FileRow[];
    listMetas(collection: string): FileRow[];
    getById(id: string): FileRow | null;
    getByPath(collection: string, path: string): FileRow | null;
    setCompiled(id: string, compiled: string): void;
    /** Section-based weighted search (BM25 + heading-level boost + breadcrumbs). */
    search(
        collections: string | string[],
        query: string,
        opts?: SearchOptions,
    ): SearchResult[];
    setMeta(key: string, value: string): void;
    getMeta(key: string): string | null;
    /** Media library API (over the same DB). */
    media: import("./media.ts").MediaApi;
    close(): void;
}

export function createDbApi(db: SqliteDatabase): DbApi {
    const stmtGetMeta = db.query(
        "SELECT mtime_ms, content_hash FROM files WHERE id = ?",
    );

    const BUILTIN_COLS = [
        "id",
        "collection",
        "type",
        "path",
        "abs_path",
        "slugs",
        "locale",
        "frontmatter",
        "content_md",
        "mdast",
        "toc",
        "structured",
        "compiled",
        "mtime_ms",
        "content_hash",
        "updated_at",
    ] as const;

    /** Track which promoted columns exist (loaded from PRAGMA). */
    const existingCols = new Set<string>(
        db
            .query("PRAGMA table_info(files)")
            .all()
            .map((r) => r.name),
    );
    const promotedCols = new Set<string>(
        [...existingCols].filter((c) => c.startsWith(FIELD_PREFIX)),
    );

    function ensureColumns(fields: FieldDef[]): void {
        for (const f of fields) {
            const col = FIELD_PREFIX + f.name;
            if (existingCols.has(col)) continue;
            db.exec(
                `ALTER TABLE files ADD COLUMN "${col}" ${SQLITE_TYPE[f.sqlType]};`,
            );
            existingCols.add(col);
            promotedCols.add(col);
        }
    }

    /** Build the dynamic upsert SQL for the current promoted-column set. */
    function buildUpsert(promotedNames: string[]): {
        sql: string;
        cols: string[];
    } {
        const cols = [...BUILTIN_COLS, ...promotedNames];
        const placeholders = cols.map(() => "?").join(",");
        const updates = cols
            .filter((c) => c !== "id")
            .map((c) =>
                c === "compiled" ? "compiled=NULL" : `"${c}"=excluded."${c}"`,
            )
            .join(", ");
        const sql = `INSERT INTO files (${cols.map((c) => `"${c}"`).join(",")}) VALUES (${placeholders})
      ON CONFLICT(id) DO UPDATE SET ${updates}`;
        return { sql, cols };
    }

    const stmtDel = db.query("DELETE FROM files WHERE id = ?");
    const stmtListIdsAll = db.query("SELECT id FROM files");
    const stmtListIdsCol = db.query(
        "SELECT id FROM files WHERE collection = ?",
    );
    const stmtPages = db.query(
        "SELECT * FROM files WHERE collection = ? AND type = 'page'",
    );
    const stmtMetas = db.query(
        "SELECT * FROM files WHERE collection = ? AND type = 'meta'",
    );
    const stmtById = db.query("SELECT * FROM files WHERE id = ?");
    const stmtByPath = db.query(
        "SELECT * FROM files WHERE collection = ? AND path = ?",
    );
    const stmtSetCompiled = db.query(
        "UPDATE files SET compiled = ? WHERE id = ?",
    );
    const stmtSetKv = db.query(
        "INSERT INTO meta (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    );
    const stmtGetKv = db.query("SELECT value FROM meta WHERE key = ?");

    return {
        db,
        getFileMeta: (id) => stmtGetMeta.get(id) ?? null,
        ensureCollectionColumns: (fields) => ensureColumns(fields),
        ensureCollectionIndexes: (name, indexes, fields) => {
            const valid = new Set(fields.map((f) => f.name));
            for (const idx of indexes) {
                if (!idx.columns.every((c) => valid.has(c))) continue; // skip unknown cols
                const cols = idx.columns
                    .map((c) => `"${FIELD_PREFIX}${c}"`)
                    .join(", ");
                const idxName =
                    idx.name || `idx_${name}_${idx.columns.join("_")}`;
                const unique = idx.unique ? "UNIQUE " : "";
                db.exec(
                    `CREATE ${unique}INDEX IF NOT EXISTS "${idxName}" ON files (${cols});`,
                );
            }
        },
        upsertFile: (row, promoted) => {
            const names = [...promotedCols]; // stable order of all known promoted cols
            const { sql } = buildUpsert(names);
            const builtinValues = BUILTIN_COLS.map(
                (c) => (row as any)[c] ?? null,
            );
            const promotedValues = names.map((col) => {
                const key = col.slice(FIELD_PREFIX.length);
                return promoted && key in promoted ? promoted[key] : null;
            });
            db.query(sql).run(...builtinValues, ...promotedValues);
        },
        query: (opts) => {
            const where: string[] = ["collection = ?"];
            const params: (string | number | null)[] = [opts.collection];
            for (const f of opts.where ?? []) {
                const col = `"${FIELD_PREFIX}${f.field}"`;
                if (f.op === "IS NULL" || f.op === "IS NOT NULL") {
                    where.push(`${col} ${f.op}`);
                    continue;
                }
                where.push(`${col} ${f.op} ?`);
                const v = f.value;
                params.push(
                    v == null ? null : typeof v === "boolean" ? (v ? 1 : 0) : v,
                );
            }
            let sql = `SELECT * FROM files WHERE ${where.join(" AND ")}`;
            if (opts.orderBy)
                sql += ` ORDER BY "${FIELD_PREFIX}${opts.orderBy.field}" ${opts.orderBy.dir ?? "ASC"}`;
            if (opts.limit != null) sql += ` LIMIT ${Math.trunc(opts.limit)}`;
            if (opts.offset != null)
                sql += ` OFFSET ${Math.trunc(opts.offset)}`;
            return db.query(sql).all(...params);
        },
        indexSections: (collection, page, mdast) => {
            indexPageSections(db, collection, page, mdast);
        },
        clearSections: (collection, pagePath) => {
            clearPageSections(db, collection, pagePath);
        },
        deleteFile: (id) => {
            const row = stmtById.get(id);
            stmtDel.run(id);
            if (row) clearPageSections(db, row.collection, row.path);
        },
        listIds: (collection) =>
            (collection
                ? stmtListIdsCol.all(collection)
                : stmtListIdsAll.all()
            ).map((r) => r.id),
        listPages: (collection) => stmtPages.all(collection),
        listPagesForLocale: (collection, locale, defaultLocale) => {
            const all = stmtPages.all(collection) as FileRow[];
            // default-locale rows have locale NULL or == defaultLocale
            const byPath = new Map<string, FileRow>();
            for (const r of all) {
                const rl = r.locale ?? defaultLocale;
                if (rl === defaultLocale) byPath.set(r.path, r); // base/default first
            }
            if (locale !== defaultLocale) {
                for (const r of all) {
                    if (r.locale === locale) byPath.set(r.path, r); // localized shadows default
                }
            }
            return [...byPath.values()];
        },
        listMetas: (collection) => stmtMetas.all(collection),
        getById: (id) => stmtById.get(id) ?? null,
        getByPath: (collection, path) =>
            stmtByPath.get(collection, path) ?? null,
        setCompiled: (id, compiled) => {
            stmtSetCompiled.run(compiled, id);
        },
        search: (collections, query, opts) =>
            ftsSearch(
                db,
                Array.isArray(collections) ? collections : [collections],
                query,
                opts,
            ),
        setMeta: (key, value) => {
            stmtSetKv.run(key, value);
        },
        getMeta: (key) => stmtGetKv.get(key)?.value ?? null,
        media: createMediaApi(db),
        close: () => db.close(),
    };
}
