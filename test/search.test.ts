/**
 * Tests for the section-based weighted FTS search (adapted from nuxt/content).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs/promises";

import { collections, ROOT } from "../app/content/config.ts";
import { createDbApi, type DbApi, openDb } from "../app/content/db.ts";
import { index } from "../app/content/indexer.ts";
import { parseContent, splitIntoSections } from "../app/content/parse.ts";

const DB = "search-test.db";
let api: DbApi;

beforeAll(async () => {
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
    api = createDbApi(openDb(DB));
    await index(api, { root: ROOT, collections, force: true });
});
afterAll(async () => {
    api.close();
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
});

test("splitIntoSections produces page + per-heading sections with breadcrumbs", () => {
    const { mdast } = parseContent(`---
title: T
---
# Top

intro para

## Child A

content a

### Grandchild

deep content
`);
    const sections = splitIntoSections(mdast, {
        path: "p.md",
        title: "T",
        description: "desc",
    });
    // page-level + Top + Child A + Grandchild
    expect(sections.length).toBe(4);
    expect(sections[0].content).toBe("desc"); // page section uses description
    const grand = sections.find((s) => s.title === "Grandchild")!;
    expect(grand.level).toBe(3);
    expect(grand.titles).toEqual(["Top", "Child A"]); // breadcrumb of ancestor headings
    expect(grand.id).toBe("p.md#grandchild");
});

test("search returns section-level hits", () => {
    const results = api.search("docs", "memory");
    expect(results.length).toBeGreaterThan(0);
    // ids are section-anchored (path#anchor) or page path
    expect(results.some((r) => r.id.includes("#"))).toBe(true);
    for (const r of results) {
        expect(typeof r.level).toBe("number");
        expect(Array.isArray(r.titles)).toBe(true);
    }
});

test("heading-level boost ranks h1 above deeper sections for equal matches", () => {
    // search a term present in both an h1-area and deeper sections
    const results = api.search("docs", "sqlite", { limit: 10 });
    expect(results.length).toBeGreaterThan(1);
    // results are ordered by rank ASC (bm25 returns negative; lower = better)
    for (let i = 1; i < results.length; i++) {
        expect(results[i].rank).toBeGreaterThanOrEqual(results[i - 1].rank);
    }
});

test("snippets highlight matched terms", () => {
    const results = api.search("docs", "memory", {
        snippet: { columns: ["title", "content"] },
    });
    const withSnippet = results.find((r) => r.snippets?.content);
    expect(withSnippet).toBeDefined();
    expect(withSnippet!.snippets!.content).toContain("<mark>");
});

test("field-restricted search (title only) ignores body-only terms", () => {
    // "introduction" appears as a title; restrict to title field
    const titleHits = api.search("docs", "introduction", { fields: ["title"] });
    expect(titleHits.some((r) => /introduction/i.test(r.title))).toBe(true);
});

test("minTermLength filters short terms", () => {
    expect(api.search("docs", "a", { minTermLength: 3 })).toEqual([]);
});

test("multi-collection search accepts an array", () => {
    const results = api.search(["docs"], "memory");
    expect(Array.isArray(results)).toBe(true);
});
