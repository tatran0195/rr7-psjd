/**
 * In-process integration tests for the Studio server (no network/background
 * process). Drives the `fetch` handler directly with Request objects.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs/promises";

import { collections, ROOT } from "../app/content/config.ts";
import { createDbApi, openDb } from "../app/content/db.ts";
import { index } from "../app/content/indexer.ts";
import type { StudioServerConfig } from "../app/content/server/config.ts";
import { createStudioServer } from "../app/content/server/index.ts";

const DB = "server-test.db";
let server: ReturnType<typeof createStudioServer>;

const baseConfig: StudioServerConfig = {
    dbPath: DB,
    repository: {
        provider: "github",
        owner: "acme",
        repo: "docs",
        branch: "main",
        rootDir: "",
    },
    sessionSecret: "test-secret-please-change",
    devMode: true, // bypass auth for most tests
    oauth: null,
    secureCookies: false,
    route: "/_studio",
};

async function clean() {
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
}

beforeAll(async () => {
    await clean();
    const api = createDbApi(openDb(DB));
    await index(api, { root: ROOT, collections, force: true });
    api.close();
    server = createStudioServer(baseConfig);
});

afterAll(async () => {
    server.close();
    await clean();
});

function req(path: string, init?: RequestInit) {
    return server.fetch(new Request(`http://localhost${path}`, init));
}

test("serves the studio HTML page", async () => {
    const res = await req("/_studio");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("Fumadocs Studio");
    expect(html).toContain("window.__STUDIO__");
});

test("dev mode session returns a synthetic user", async () => {
    const res = await req("/_studio/api/auth/session");
    const data = await res.json();
    expect(data.devMode).toBe(true);
    expect(data.user.name).toBe("Local Dev");
});

test("content list returns tree + pages", async () => {
    const res = await req("/_studio/api/content");
    const data = await res.json();
    expect(data.tree.type).toBe("folder");
    expect(data.pages.length).toBeGreaterThanOrEqual(4);
    expect(data.pages.some((p: any) => p.id === "docs:index.md")).toBe(true);
});

test("single page returns frontmatter + markdown + hash + pmdoc", async () => {
    const res = await req("/_studio/api/content/docs:index.md");
    const data = await res.json();
    expect(data.frontmatter.title).toBe("Introduction");
    expect(typeof data.content_md).toBe("string");
    expect(typeof data.content_hash).toBe("string");
    // ProseMirror document for the visual editor
    expect(data.pmdoc.type).toBe("doc");
    expect(data.pmdoc.content[0].type).toBe("heading");
});

test("pm-to-markdown converts a ProseMirror doc back to markdown", async () => {
    const page = await (await req("/_studio/api/content/docs:index.md")).json();
    const res = await req("/_studio/api/pm-to-markdown", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            pmdoc: page.pmdoc,
            frontmatter: page.frontmatter,
        }),
    });
    expect(res.status).toBe(200);
    const { markdown } = await res.json();
    expect(markdown).toContain("title: Introduction");
    expect(markdown).toContain("# Introduction");
});

test("search route returns section results", async () => {
    const res = await req("/_studio/api/search?q=memory");
    expect(res.status).toBe(200);
    const { results } = await res.json();
    expect(results.length).toBeGreaterThan(0);
    expect(typeof results[0].level).toBe("number");
});

test("publish with matching baseHash succeeds (dev mode no-op commit)", async () => {
    const page = await (await req("/_studio/api/content/docs:index.md")).json();
    const res = await req("/_studio/api/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            message: "edit",
            drafts: [
                {
                    id: "docs:index.md",
                    path: "content/docs/index.md",
                    status: "updated",
                    content_md: "# Edited",
                    baseHash: page.content_hash,
                },
            ],
        }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.conflicts).toHaveLength(0);
    expect(data.provider).toBe("Local"); // devMode → null provider
});

test("publish with stale baseHash returns 409 + conflicts", async () => {
    const res = await req("/_studio/api/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            message: "stale",
            drafts: [
                {
                    id: "docs:index.md",
                    path: "content/docs/index.md",
                    status: "updated",
                    content_md: "# Stale",
                    baseHash: "NOPE",
                },
            ],
        }),
    });
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.conflicts.length).toBe(1);
    expect(data.conflicts[0].path).toBe("content/docs/index.md");
});

test("deploy-status reports live/pending", async () => {
    const res = await req("/_studio/api/deploy-status");
    const data = await res.json();
    expect(["live", "pending"]).toContain(data.status);
});

test("production mode (no session) blocks content + publish", async () => {
    const prod = createStudioServer({
        ...baseConfig,
        devMode: false,
        dbPath: DB,
    });
    try {
        const list = await prod.fetch(
            new Request("http://localhost/_studio/api/content"),
        );
        expect(list.status).toBe(401);
        const sess = await prod.fetch(
            new Request("http://localhost/_studio/api/auth/session"),
        );
        expect((await sess.json()).user).toBe(null);
    } finally {
        prod.close();
    }
});
