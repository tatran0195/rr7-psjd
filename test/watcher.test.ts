/**
 * Test the chokidar dev watcher: edits to content trigger incremental re-index.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs/promises";
import path from "node:path";

import { createDbApi, type DbApi, openDb } from "../app/content/db.ts";
import { index } from "../app/content/indexer.ts";
import {
    defineCollection,
    pageSchema,
    resolveCollections,
} from "../app/content/schema/define.ts";
import { type ContentWatcher, watchContent } from "../app/content/watcher.ts";

const ROOT = path.resolve("test-watch-root");
const DB = "watcher-test.db";
const collections = resolveCollections({
    docs: defineCollection({
        type: "doc",
        dir: "content",
        patterns: ["**/*.md"],
        schema: pageSchema,
    }),
});

let api: DbApi;
let watcher: ContentWatcher;

beforeAll(async () => {
    await fs.rm(ROOT, { recursive: true, force: true });
    await fs.mkdir(path.join(ROOT, "content"), { recursive: true });
    await fs.writeFile(
        path.join(ROOT, "content", "a.md"),
        "---\ntitle: Alpha\n---\n# Alpha\n\noriginal body\n",
    );
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
    api = createDbApi(openDb(DB));
    await index(api, { root: ROOT, collections, force: true });
});

afterAll(async () => {
    await watcher?.close();
    api.close();
    await fs.rm(ROOT, { recursive: true, force: true });
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
});

function waitFor(pred: () => boolean, timeoutMs = 3000): Promise<void> {
    return new Promise((res, rej) => {
        const t0 = Date.now();
        const iv = setInterval(() => {
            if (pred()) {
                clearInterval(iv);
                res();
            } else if (Date.now() - t0 > timeoutMs) {
                clearInterval(iv);
                rej(new Error("timeout waiting for condition"));
            }
        }, 50);
    });
}

test("watcher re-indexes on change and add", async () => {
    let reindexes = 0;
    watcher = watchContent(api, {
        root: ROOT,
        collections,
        debounce: 50,
        onReindex: () => {
            reindexes++;
        },
    });
    // give chokidar a moment to attach
    await new Promise((r) => setTimeout(r, 300));

    // 1. change existing file
    await fs.writeFile(
        path.join(ROOT, "content", "a.md"),
        "---\ntitle: Alpha\n---\n# Alpha\n\nUPDATED body with kiwitext\n",
    );
    await waitFor(() => reindexes >= 1);
    expect(api.search("docs", "kiwitext").length).toBeGreaterThan(0);

    // 2. add a new file
    await fs.writeFile(
        path.join(ROOT, "content", "b.md"),
        "---\ntitle: Beta\n---\n# Beta\n\nbrand new page\n",
    );
    await waitFor(() => api.getById("docs:b.md") != null);
    expect(api.getById("docs:b.md")).toBeTruthy();

    // 3. delete a file
    await fs.rm(path.join(ROOT, "content", "b.md"));
    await waitFor(() => api.getById("docs:b.md") == null);
    expect(api.getById("docs:b.md")).toBe(null);
});
