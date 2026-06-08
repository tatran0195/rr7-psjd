import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs/promises";

import { collections, ROOT } from "../app/content/config.ts";
import { createDbApi, type DbApi, openDb } from "../app/content/db.ts";
import { computeSlugs, index } from "../app/content/indexer.ts";
import { mdastToMarkdown, parseContent } from "../app/content/parse.ts";
import { buildPageTree, getPage, sqliteSource } from "../app/content/source.ts";

const DB = "test.db";
let api: DbApi;

beforeAll(async () => {
    await fs.rm(DB, { force: true });
    await fs.rm(`${DB}-wal`, { force: true });
    await fs.rm(`${DB}-shm`, { force: true });
    api = createDbApi(openDb(DB));
    await index(api, { root: ROOT, collections, force: true });
});

afterAll(async () => {
    api.close();
    await fs.rm(DB, { force: true });
    await fs.rm(`${DB}-wal`, { force: true });
    await fs.rm(`${DB}-shm`, { force: true });
});

test("indexes all doc pages", () => {
    expect(api.listPages("docs").length).toBeGreaterThanOrEqual(4);
});

test("computeSlugs follows fumadocs conventions", () => {
    expect(computeSlugs("index.md")).toEqual([]);
    expect(computeSlugs("guides/getting-started.md")).toEqual([
        "guides",
        "getting-started",
    ]);
    expect(computeSlugs("api/index.mdx")).toEqual(["api"]);
});

test("sqliteSource emits the Fumadocs VirtualFile contract", () => {
    const source = sqliteSource(api, "docs");
    const files = source.files();
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
        expect(["page", "meta"]).toContain(f.type);
        expect(typeof f.path).toBe("string");
        expect(f.data).toBeDefined();
    }
});

test("getPage resolves by slug and renders lazily", () => {
    const source = sqliteSource(api, "docs");
    const page = getPage(source, ["guides", "getting-started"]);
    expect(page).toBeDefined();
    expect(page!.data.title).toBe("Getting Started");
    const body = page!.data.body!();
    expect(body.html).toContain("<h1");
    expect(body.toc.length).toBeGreaterThan(0);
});

test("buildPageTree produces a nested tree (loader parity)", () => {
    const tree = buildPageTree(sqliteSource(api, "docs"), "/docs");
    const folders = tree
        .children!.filter((c) => c.type === "folder")
        .map((c) => c.name);
    expect(folders).toContain("guides");
});

test("FTS5 search returns relevant results", () => {
    const results = api.search("docs", "memory", { limit: 10 });
    expect(results.length).toBeGreaterThan(0);
});

test("compiled cache populates on render and matches", () => {
    const id = "docs:index.md";
    api.setCompiled(id, ""); // reset
    const source = sqliteSource(api, "docs", { cacheCompiled: true });
    const page = source
        .files()
        .find((f) => f.type === "page" && f.path === "index.md") as any;
    const first = page.data.body();
    const cachedRow = api.getById(id)!;
    expect(cachedRow.compiled).not.toBeNull();
    const second = page.data.body();
    expect(second.html).toBe(first.html);
});

test("MDAST round-trips back to markdown (studio publish path)", () => {
    const raw = "# Hello\n\nSome **bold** text.\n";
    const parsed = parseContent(raw);
    const md = mdastToMarkdown(parsed.mdast, parsed.frontmatter);
    expect(md).toContain("# Hello");
    expect(md).toContain("**bold**");
});
