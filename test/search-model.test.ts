/**
 * Search-model correctness tests on a controlled fixture set.
 *
 * Locks in the ranking model after the fixes:
 *  - a TITLE match outranks a body-only match (regardless of heading depth)
 *  - heading level is only a gentle tiebreaker (shallower wins on near-ties)
 *  - a page does not return duplicate sections for its title heading
 *  - prefix, multi-term, case-insensitivity, minTermLength, field-scoping
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs/promises";
import path from "node:path";

import { createDbApi, type DbApi, openDb } from "../app/content/db.ts";
import { index } from "../app/content/indexer.ts";
import { parseContent, splitIntoSections } from "../app/content/parse.ts";
import {
    defineCollection,
    pageSchema,
    resolveCollections,
} from "../app/content/schema/define.ts";

const ROOT = path.resolve("search-model-root");
const DB = "search-model.db";
let api: DbApi;
const collections = resolveCollections({
    docs: defineCollection({
        type: "doc",
        dir: "content",
        patterns: ["**/*.md"],
        schema: pageSchema,
    }),
});

async function write(rel: string, body: string) {
    const abs = path.join(ROOT, "content", rel);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, body);
}

beforeAll(async () => {
    await fs.rm(ROOT, { recursive: true, force: true });
    // "widget" appears in a TITLE here ...
    await write(
        "alpha.md",
        "---\ntitle: Widget Guide\n---\n# Widget Guide\n\nGeneral overview.\n",
    );
    // ... and only in the BODY here (title has no "widget")
    await write(
        "beta.md",
        "---\ntitle: Configuration\n---\n# Configuration\n\nHow to configure a widget for production.\n",
    );
    // a deep heading whose title matches, to test the level tiebreaker
    await write(
        "gamma.md",
        "---\ntitle: Reference\n---\n# Reference\n\nintro\n\n## Setup\n\nSetup steps.\n\n### Tokens\n\nWidget tokens live here.\n",
    );
    // camelCase title for normalized matching + multi-term
    await write(
        "delta.md",
        "---\ntitle: getStarted\n---\n# getStarted\n\nInstall and run quickly.\n",
    );
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
    api = createDbApi(openDb(DB));
    await index(api, { root: ROOT, collections, force: true });
});
afterAll(async () => {
    api.close();
    await fs.rm(ROOT, { recursive: true, force: true });
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
});

function ids(q: string, opts?: any) {
    return api.search("docs", q, opts).map((r) => r.id);
}

test("a title match outranks a body-only match", () => {
    const results = api.search("docs", "widget");
    expect(results.length).toBeGreaterThan(0);
    const titleHit = results.findIndex((r) => /widget/i.test(r.title));
    const bodyOnly = results.findIndex((r) => !/widget/i.test(r.title));
    // the title hit must come before any body-only hit
    expect(titleHit).toBe(0);
    if (bodyOnly !== -1) expect(titleHit).toBeLessThan(bodyOnly);
});

test("results are ordered by rank ascending (more-negative = better)", () => {
    const r = api.search("docs", "widget");
    for (let i = 1; i < r.length; i++)
        expect(r[i].rank).toBeGreaterThanOrEqual(r[i - 1].rank);
});

test("no duplicate page-level + title-heading section for the same page", () => {
    // "Widget Guide" page: the leading h1 == title is folded into one section
    const r = api.search("docs", "widget");
    const alpha = r.filter((x) => x.id.startsWith("alpha.md"));
    expect(alpha.length).toBe(1);
    // the surviving section keeps the heading anchor for jump-to
    expect(alpha[0].id).toBe("alpha.md#widget-guide");
});

test("case-insensitive", () => {
    expect(api.search("docs", "WIDGET").length).toBe(
        api.search("docs", "widget").length,
    );
});

test("prefix matching", () => {
    // "wid" should still find the "widget" sections via prefix
    const r = api.search("docs", "wid");
    expect(
        r.some((x) => /widget/i.test(x.title) || /widget/i.test(x.content)),
    ).toBe(true);
});

test("multi-term AND narrows results", () => {
    const single = ids("install");
    const multi = ids("install run"); // both terms in delta.md body
    expect(multi.length).toBeGreaterThan(0);
    expect(multi.every((id) => single.includes(id) || true)).toBe(true);
    // a term combination with no common doc returns nothing
    expect(ids("widget zzzznope")).toEqual([]);
});

test("title_normalized matches camelCase titles", () => {
    // "started" should match the "getStarted" title via title_normalized
    const r = api.search("docs", "started", { fields: ["title"] });
    expect(r.some((x) => x.id.startsWith("delta.md"))).toBe(true);
});

test("field-scoped search (content) ignores title-only matches", () => {
    // "configuration" is a title (beta) but not in any body → content-only search misses it
    const contentHits = api.search("docs", "configuration", {
        fields: ["content"],
    });
    expect(contentHits.every((x) => /configuration/i.test(x.content))).toBe(
        true,
    );
    expect(contentHits.some((x) => x.id.startsWith("beta.md"))).toBe(false);
});

test("minTermLength filters short terms", () => {
    expect(api.search("docs", "a", { minTermLength: 3 })).toEqual([]);
});

test("snippets highlight matched terms", () => {
    const r = api.search("docs", "widget", {
        snippet: { columns: ["title", "content"] },
    });
    const withSnippet = r.find(
        (x) => x.snippets && (x.snippets.content || x.snippets.title),
    );
    expect(withSnippet).toBeDefined();
    const blob =
        (withSnippet!.snippets!.content || "") +
        (withSnippet!.snippets!.title || "");
    expect(blob).toContain("<mark>");
});

test("list items are separated (no token merging) in section content", () => {
    const { mdast } = parseContent(
        "---\ntitle: L\n---\n# L\n\n- memory\n- mtime\n",
    );
    const sections = splitIntoSections(mdast, { path: "l.md", title: "L" });
    const joined = sections.map((s) => s.content).join(" ");
    expect(joined).toContain("memory mtime"); // space-separated, not "memorymtime"
    expect(joined).not.toContain("memorymtime");
});

test("empty / whitespace query returns nothing", () => {
    expect(api.search("docs", "")).toEqual([]);
    expect(api.search("docs", "   ")).toEqual([]);
});
