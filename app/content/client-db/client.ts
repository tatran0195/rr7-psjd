/**
 * Browser-side WASM SQLite client (nuxt/content-style client database).
 *
 * Loads a SQLite dump into an in-browser WASM database (sql.js) and runs the
 * same queries the server does — page tree, getPage, section search — entirely
 * client-side, so navigation/search after first load needs no server requests.
 *
 * This module is runtime-agnostic about HOW sql.js is provided: pass an
 * `initSqlJs`-compatible factory (from the `sql.js` package or a CDN) and a URL
 * to the dump. It re-uses the SAME SQL the server search uses (src/search.ts).
 */
import { SECTIONS_TABLE } from "../search.ts";

/** Minimal shape of a sql.js Database we depend on. */
export interface SqlJsDatabase {
    exec(
        sql: string,
        params?: unknown[],
    ): { columns: string[]; values: unknown[][] }[];
    prepare(sql: string): {
        bind(params: unknown[]): void;
        step(): boolean;
        getAsObject(): Record<string, unknown>;
        free(): void;
    };
    close(): void;
}
export interface SqlJsStatic {
    Database: new (data?: Uint8Array) => SqlJsDatabase;
}
export type InitSqlJs = (config?: {
    locateFile?: (f: string) => string;
}) => Promise<SqlJsStatic>;

export interface ClientDbOptions {
    /** the sql.js initializer (from `import initSqlJs from 'sql.js'`) */
    initSqlJs: InitSqlJs;
    /** URL of the .wasm file for sql.js */
    wasmUrl?: string;
    /** URL of the SQLite dump to download */
    dumpUrl: string;
    /** optional cached bytes (e.g. from IndexedDB) to skip the download */
    bytes?: Uint8Array;
}

export interface ClientPage {
    id: string;
    path: string;
    slugs: string[];
    frontmatter: Record<string, unknown>;
}
export interface ClientSearchResult {
    id: string;
    title: string;
    titles: string[];
    level: number;
    content: string;
    rank: number;
}

export class ClientContentDB {
    private constructor(private db: SqlJsDatabase) {}

    static async load(opts: ClientDbOptions): Promise<ClientContentDB> {
        const SQL = await opts.initSqlJs(
            opts.wasmUrl ? { locateFile: () => opts.wasmUrl! } : undefined,
        );
        const bytes =
            opts.bytes ??
            new Uint8Array(await (await fetch(opts.dumpUrl)).arrayBuffer());
        return new ClientContentDB(new SQL.Database(bytes));
    }

    private rows(
        sql: string,
        params: unknown[] = [],
    ): Record<string, unknown>[] {
        const stmt = this.db.prepare(sql);
        stmt.bind(params);
        const out: Record<string, unknown>[] = [];
        while (stmt.step()) out.push(stmt.getAsObject());
        stmt.free();
        return out;
    }

    listPages(collection = "docs"): ClientPage[] {
        return this.rows(
            "SELECT id, path, slugs, frontmatter FROM files WHERE collection = ? AND type = 'page'",
            [collection],
        ).map((r) => ({
            id: r.id as string,
            path: r.path as string,
            slugs: r.slugs ? JSON.parse(r.slugs as string) : [],
            frontmatter: JSON.parse(r.frontmatter as string),
        }));
    }

    getPage(
        slugs: string[],
        collection = "docs",
    ): (ClientPage & { content_md: string }) | null {
        const pages = this.listPages(collection);
        const target = slugs.join("/");
        const page = pages.find((p) => p.slugs.join("/") === target);
        if (!page) return null;
        const row = this.rows("SELECT content_md FROM files WHERE id = ?", [
            page.id,
        ])[0];
        return { ...page, content_md: (row?.content_md as string) ?? "" };
    }

    /**
     * Section search, client-side. Stock sql.js doesn't bundle FTS5, so we scan
     * the plain `content_sections` mirror with LIKE and score in JS, approximating
     * the server's weighting: title matches >> content matches, with a
     * heading-level boost (h1 > h4). Same result shape as the server.
     */
    search(
        query: string,
        collection = "docs",
        limit = 20,
    ): ClientSearchResult[] {
        const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
        if (!terms.length) return [];

        // candidate set via a coarse LIKE on the first (longest) term, then refine in JS
        const like = `%${terms.sort((a, b) => b.length - a.length)[0].replace(/[%_]/g, "")}%`;
        const candidates = this.rows(
            `SELECT id, title, title_normalized, titles, content, level FROM ${SECTIONS_TABLE}
       WHERE collection = ? AND (lower(title) LIKE ? OR lower(content) LIKE ? OR lower(title_normalized) LIKE ?)`,
            [collection, like, like, like],
        );

        const scored: ClientSearchResult[] = [];
        for (const r of candidates) {
            const title = ((r.title as string) || "").toLowerCase();
            const titleNorm = (
                (r.title_normalized as string) || ""
            ).toLowerCase();
            const content = ((r.content as string) || "").toLowerCase();
            const level = (r.level as number) || 1;

            let score = 0;
            let matchedAll = true;
            for (const term of terms) {
                const inTitle =
                    title.includes(term) || titleNorm.includes(term);
                const inContent = content.includes(term);
                if (!inTitle && !inContent) {
                    matchedAll = false;
                    break;
                }
                score += (inTitle ? 20 : 0) + (inContent ? 5 : 0);
            }
            if (!matchedAll) continue;
            // heading-level boost (lower level → higher rank); negative like bm25.
            const rank = -(score / level ** 0.5);
            scored.push({
                id: r.id as string,
                title: r.title as string,
                titles: JSON.parse((r.titles as string) || "[]"),
                level,
                content: r.content as string,
                rank,
            });
        }
        scored.sort((a, b) => a.rank - b.rank);
        return scored.slice(0, limit);
    }

    close(): void {
        this.db.close();
    }
}
