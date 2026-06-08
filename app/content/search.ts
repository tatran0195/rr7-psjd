/**
 * Section-based weighted full-text search — adapted from nuxt/content's
 * `src/runtime/internal/search.ts`, implemented directly on `bun:sqlite` FTS5.
 *
 * What we reuse from nuxt/content (verified against their source):
 *  - split pages into sections by heading → one FTS row per section
 *    (id = path#anchor, title, title_normalized, titles[] breadcrumb, content, level)
 *  - BM25 column weighting (title >> content)
 *  - heading-level boost: rank = bm25 / pow(level, exponent)  (h1 > h4)
 *  - title_normalized (split camelCase) for better matching
 *  - prefix queries ("term"*), per-field queries, minTermLength
 *  - snippet() for content + regex highlight for title; breadcrumb titles[]
 */

import type { Root } from "mdast";

import { splitIntoSections } from "./parse.ts";
import type { SqliteDatabase as Database } from "./sqlite-driver.ts";

export const FTS_TABLE = "content_fts";
/**
 * Plain (non-FTS) mirror of the section rows. The server ranks with FTS5
 * (content_fts); this table lets the BROWSER search client-side with stock
 * sql.js, which doesn't bundle the FTS5 extension. Both are kept in sync.
 */
export const SECTIONS_TABLE = "content_sections";

export interface SearchOptions {
    /** max results (default 20) */
    limit?: number;
    /** restrict to columns (default: all) */
    fields?: ("title" | "content")[];
    /** ignore terms shorter than this (default 1) */
    minTermLength?: number;
    weights?: {
        title?: number; // default 20
        content?: number; // default 5
        heading?: number; // level-boost exponent, default 0.5
    };
    snippet?: {
        columns?: ("title" | "content")[];
        around?: number; // tokens of context, default 30
        tag?: string; // wrap tag, default 'mark'
    };
}

export interface SearchResult {
    collection: string;
    id: string;
    title: string;
    titles: string[];
    level: number;
    content: string;
    rank: number;
    snippets?: { title?: string; content?: string };
}

export function createFtsTable(db: Database): void {
    db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS ${FTS_TABLE} USING fts5(
      collection UNINDEXED, id UNINDEXED,
      title, title_normalized, titles UNINDEXED, content, level UNINDEXED,
      tokenize='unicode61'
    );
    CREATE TABLE IF NOT EXISTS ${SECTIONS_TABLE} (
      collection TEXT NOT NULL, id TEXT NOT NULL,
      title TEXT, title_normalized TEXT, titles TEXT, content TEXT, level INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_sections_col ON ${SECTIONS_TABLE}(collection);
  `);
}

/** Remove all section rows (FTS + plain mirror) for a page id. */
export function clearPageSections(
    db: Database,
    collection: string,
    pagePath: string,
): void {
    // section ids are `${path}` and `${path}#anchor`
    for (const table of [FTS_TABLE, SECTIONS_TABLE]) {
        db.query(
            `DELETE FROM ${table} WHERE collection = ? AND (id = ? OR id LIKE ?)`,
        ).run(collection, pagePath, `${pagePath}#%`);
    }
}

/** Index one page's sections into both the FTS table and the plain mirror. */
export function indexPageSections(
    db: Database,
    collection: string,
    page: { path: string; title: string; description?: string },
    mdast: Root,
): number {
    clearPageSections(db, collection, page.path);
    const sections = splitIntoSections(mdast, page);
    const ftsStmt = db.query(
        `INSERT INTO ${FTS_TABLE} (collection, id, title, title_normalized, titles, content, level)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const plainStmt = db.query(
        `INSERT INTO ${SECTIONS_TABLE} (collection, id, title, title_normalized, titles, content, level)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const s of sections) {
        const titleNormalized = s.title.replace(/([a-z])([A-Z])/g, "$1 $2");
        const args = [
            collection,
            s.id,
            s.title,
            titleNormalized,
            JSON.stringify(s.titles),
            s.content,
            s.level,
        ] as const;
        ftsStmt.run(...args);
        plainStmt.run(...args);
    }
    return sections.length;
}

/** Weighted, section-level search across one or more collections. */
export function search(
    db: Database,
    collections: string[],
    query: string,
    opts: SearchOptions = {},
): SearchResult[] {
    const { limit = 20, snippet, fields, minTermLength = 1, weights } = opts;
    // Title columns are weighted far above content so a title match always
    // outranks a body-only match; the heading-level boost is a gentle tiebreaker.
    const titleWeight = weights?.title ?? 40;
    const contentWeight = weights?.content ?? 4;
    const headingExponent = weights?.heading ?? 0.2;

    const tag = (snippet?.tag ?? "mark").replace(/[^a-z0-9]/gi, "");
    const pre = `<${tag}>`;
    const post = `</${tag}>`;

    const terms = query.split(/\s+/).filter((t) => t.length >= minTermLength);
    if (!terms.length || collections.length === 0) return [];

    // FTS5 column order: collection, id, title, title_normalized, titles, content, level
    // bm25() is NEGATIVE in SQLite (more negative = better); ORDER BY rank ASC.
    // Boost title columns so a title match outranks a body-only match.
    const bm25Expr = `bm25(${FTS_TABLE}, 0, 0, ${titleWeight}, ${titleWeight}, 0, ${contentWeight}, 0)`;
    // Heading-level boost: shallower headings (h1) should rank ABOVE deeper ones.
    // Because bm25 is negative, we MULTIPLY by a factor that is largest for level 1
    // ( (1 + maxLevel - level)^exponent ), making h1 rows *more negative* = better.
    // Guarded with COALESCE(level,1) so a NULL level never breaks the ordering.
    const MAX_LEVEL = 6;
    const rankExpr =
        headingExponent > 0
            ? `(${bm25Expr} * pow(${MAX_LEVEL + 1} - COALESCE(level, 1), ${headingExponent}))`
            : bm25Expr;

    let selectClause = `collection, id, title, titles, content, level, ${rankExpr} as rank`;
    const snippetColumns = snippet?.columns ?? (snippet ? ["content"] : []);
    const around = Number(snippet?.around) || 30;
    const wantContentSnippet = snippetColumns.includes("content");
    if (wantContentSnippet) {
        // content is column index 5 (0-based)
        selectClause += `, snippet(${FTS_TABLE}, 5, '${pre}', '${post}', '...', ${around}) as snippet_content`;
    }

    // map a requested field to the actual FTS columns it should search.
    // "title" also searches title_normalized (camelCase-split) so e.g. a scoped
    // "started" still matches a "getStarted" title.
    const fieldColumns = (f: string): string[] =>
        f === "title" ? ["title", "title_normalized"] : [f];

    const ftsQuery = terms
        .map((term) => {
            const escaped = term.replace(/"/g, '""');
            if (fields?.length) {
                const cols = fields.flatMap(fieldColumns);
                return `(${cols.map((c) => `${c} : "${escaped}"*`).join(" OR ")})`;
            }
            return `"${escaped}"*`;
        })
        .join(" ");

    const placeholders = collections.map(() => "?").join(", ");
    const sql = `SELECT ${selectClause} FROM ${FTS_TABLE}
    WHERE ${FTS_TABLE} MATCH ? AND collection IN (${placeholders})
    ORDER BY rank LIMIT ?`;

    let rows: Record<string, unknown>[];
    try {
        rows = db.query(sql).all(ftsQuery, ...collections, limit) as Record<
            string,
            unknown
        >[];
    } catch {
        return [];
    }

    const wantTitleSnippet = snippetColumns.includes("title");
    const titleRegex = wantTitleSnippet
        ? new RegExp(
              `(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
              "gi",
          )
        : null;

    return rows.map((row) => ({
        collection: row.collection as string,
        id: row.id as string,
        title: row.title as string,
        titles: JSON.parse((row.titles as string) || "[]"),
        level: row.level as number,
        content: row.content as string,
        rank: row.rank as number,
        ...(snippetColumns.length && {
            snippets: {
                ...(wantTitleSnippet && {
                    title: (row.title as string).replace(
                        titleRegex!,
                        `${pre}$1${post}`,
                    ),
                }),
                ...(wantContentSnippet && {
                    content: row.snippet_content as string,
                }),
            },
        }),
    }));
}
