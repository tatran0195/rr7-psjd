#!/usr/bin/env bun
/**
 * End-to-end demo of the whole flow in one run:
 *   1. index content → SQLite
 *   2. build page tree (loader parity)
 *   3. query + lazy render a page
 *   4. FTS5 search
 *   5. studio: edit → draft → publish plan (dry-run GitHub commit)
 *
 *   bun run scripts/demo.ts
 */
import fs from "node:fs/promises";

import { collections, ROOT } from "../app/content/config.ts";
import { createDbApi, openDb } from "../app/content/db.ts";
import type { Repository } from "../app/content/git/index.ts";
import { index } from "../app/content/indexer.ts";
import { parseContent } from "../app/content/parse.ts";
import { buildPageTree, getPage, sqliteSource } from "../app/content/source.ts";
import {
    type Draft,
    DraftStatus,
    draftToRawFile,
    publish,
} from "../app/content/studio.ts";

const DB = "demo.db";
await fs.rm(DB, { force: true }).catch(() => {});
await fs.rm(`${DB}-wal`, { force: true }).catch(() => {});
await fs.rm(`${DB}-shm`, { force: true }).catch(() => {});

const api = createDbApi(openDb(DB));

const h = (s: string) => console.log(`\n\x1b[1m\x1b[36m${s}\x1b[0m`);

h("1) INDEX content/ → SQLite");
const res = await index(api, { root: ROOT, collections, force: true });
console.log(
    `   scanned=${res.scanned} upserted=${res.upserted} in ${res.durationMs.toFixed(0)}ms`,
);

h("2) PAGE TREE (consumed via the Fumadocs-style loader seam)");
const source = sqliteSource(api, "docs");
function print(node: any, d = 0) {
    if (node.name !== "root")
        console.log(
            `   ${"  ".repeat(d)}${node.type === "folder" ? "📁" : "📄"} ${node.name}`,
        );
    for (const c of node.children ?? [])
        print(c, node.name === "root" ? 0 : d + 1);
}
print(buildPageTree(source, "/docs"));

h("3) QUERY + LAZY RENDER (body never bundled)");
const page = getPage(source, ["guides", "getting-started"])!;
console.log(
    `   ${page.data.title} — ${(page.data.toc!() as any[]).length} TOC items`,
);
console.log("   body:", `${page.data.body!().html.slice(0, 80)}…`);

h("4) SEARCH (SQLite FTS5, no in-bundle index)");
for (const r of api.search("memory", 3))
    console.log(`   • ${r.title} — ${r.snippet}`);

h("5) STUDIO: edit → draft → publish plan");
const _original = page.data.body!();
const edited = parseContent(`---
title: Getting Started (edited)
description: Now via Studio.
---

# Getting Started

This paragraph was edited in the visual editor and will be committed to git.
`);
const draft: Draft = {
    id: "docs:guides/getting-started.md",
    path: "content/docs/guides/getting-started.md",
    status: DraftStatus.Updated,
    frontmatter: edited.frontmatter,
    mdast: edited.mdast,
    baseHash: api.getById("docs:guides/getting-started.md")!.content_hash, // no conflict
};
console.log(`   draft status: ${draft.status}`);
console.log("   regenerated markdown to commit:\n");
console.log(
    draftToRawFile(draft)
        .content!.split("\n")
        .map((l) => `     | ${l}`)
        .join("\n"),
);

const repository: Repository = {
    provider: "github",
    owner: "acme",
    repo: "docs-site",
    branch: "main",
    rootDir: "",
};

// devMode=true → null provider → no real network call (offline demo).
const res2 = await publish(api, [draft], {
    repository,
    user: { name: "Editor", email: "editor@acme.dev" },
    message: "edit getting-started via studio",
    messagePrefix: "docs(studio):",
    devMode: true,
});
console.log(`\n   provider: ${res2.provider}`);
console.log(`   conflicts: ${res2.conflicts.length}`);
console.log(
    `   publish → ${res2.committed ? `✓ ${res2.url}` : `✗ ${res2.reason}`}`,
);
console.log(
    "\n   (set devMode:false + a real token/owner/repo to commit to GitHub or GitLab for real)",
);

api.close();
await fs.rm(DB, { force: true }).catch(() => {});
await fs.rm(`${DB}-wal`, { force: true }).catch(() => {});
await fs.rm(`${DB}-shm`, { force: true }).catch(() => {});
console.log("\n\x1b[32m✓ demo complete\x1b[0m");
