/**
 * Server-only bridge to the Bun+SQLite content layer.
 *
 * `.server.ts` ensures this never enters the client bundle, so `bun:sqlite`,
 * MDAST rendering, and page bodies stay on the server — exactly the OOM fix:
 * the client bundle contains zero page modules.
 */

import path from "node:path";

import { DB_PATH, i18n } from "~/content/config.ts";
import { createDbApi, type DbApi, openDb } from "~/content/db.ts";
import { mdastToPM } from "~/content/editor/convert.ts";
import { normalizeLocale } from "~/content/i18n.ts";
import { buildPageTree, getPage, sqliteSource } from "~/content/source.ts";

export { i18n };

/** Build source options for a (possibly undefined) requested locale. */
function localeOpts(locale?: string) {
    const loc = normalizeLocale(locale, i18n);
    return { locale: loc, defaultLocale: i18n.defaultLocale };
}

let _api: DbApi | null = null;

/** Singleton DB handle (content.db lives at the prototype root, one dir up). */
export function db(): DbApi {
    if (_api) return _api;
    // content.db lives at the repo root (built by `bun run content`).
    const dbPath = path.resolve(process.cwd(), DB_PATH);
    _api = createDbApi(openDb(dbPath));
    return _api;
}

export interface NavNode {
    name: string;
    url?: string;
    type: "page" | "folder";
    children?: NavNode[];
}

export function getPageTree(locale?: string, collection = "docs"): NavNode {
    const loc = normalizeLocale(locale, i18n);
    const baseUrl = loc === i18n.defaultLocale ? "/docs" : `/${loc}/docs`;
    const source = sqliteSource(db(), collection, localeOpts(locale));
    return buildPageTree(source, baseUrl) as NavNode;
}

export interface LoadedPage {
    path: string;
    title: string;
    description?: string;
    html: string;
    toc: { title: string; url: string; depth: number }[];
    frontmatter: Record<string, unknown>;
}

export function loadPage(
    slugs: string[],
    locale?: string,
    collection = "docs",
): LoadedPage | null {
    const api = db();
    const source = sqliteSource(api, collection, localeOpts(locale));
    const page = getPage(source, slugs);
    if (!page) return null;
    // body() renders MDAST → React (HTML) lazily, server-side, cached in SQLite
    const body = page.data.body!();
    return {
        path: page.path,
        title: String(page.data.title ?? slugs.join("/")),
        description: page.data.description as string | undefined,
        html: body.html,
        toc: body.toc,
        frontmatter: page.data as Record<string, unknown>,
    };
}

export function searchContent(
    query: string,
    _locale?: string,
    collection = "docs",
) {
    if (!query.trim()) return [];
    return db().search(collection, query, {
        limit: 20,
        snippet: { columns: ["title", "content"] },
    });
}

export interface LoadedPmDoc {
    id: string;
    title: string;
    frontmatter: Record<string, unknown>;
    pmdoc: import("~/content/editor/prosemirror-schema.ts").PMDoc;
}

/** Load a page's ProseMirror document (for the visual editor route). */
export function loadPmDoc(
    slugs: string[],
    locale?: string,
    collection = "docs",
): LoadedPmDoc | null {
    const api = db();
    const vpage = getPage(
        sqliteSource(api, collection, localeOpts(locale)),
        slugs,
    );
    if (!vpage) return null;
    // resolve the concrete DB row (locale variants share `path`, differ by id) via
    // the absolute path the source carries.
    const dbRow = vpage.absolutePath
        ? api.db
              .query("SELECT * FROM files WHERE abs_path = ?")
              .get(vpage.absolutePath)
        : api.getById(`${collection}:${vpage.path}`);
    const row = dbRow as any;
    const mdast = row?.mdast
        ? JSON.parse(row.mdast)
        : { type: "root", children: [] };
    return {
        id: row?.id ?? `${collection}:${vpage.path}`,
        title: String(vpage.data.title ?? slugs.join("/")),
        frontmatter: JSON.parse(row?.frontmatter ?? "{}"),
        pmdoc: mdastToPM(mdast),
    };
}
