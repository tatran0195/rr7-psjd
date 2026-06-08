/**
 * Media library tests: scanning/indexing, MIME detection, the media DbApi,
 * media drafts → base64 RawFiles, and the server upload route.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs/promises";
import path from "node:path";

import { createDbApi, type DbApi, openDb } from "../app/content/db.ts";
import {
    indexMedia,
    isMediaFile,
    mediaGitPath,
    mediaUrl,
    mimeOf,
} from "../app/content/media.ts";
import { loadServerConfig } from "../app/content/server/config.ts";
import { createStudioServer } from "../app/content/server/index.ts";
import {
    checkConflict,
    DraftStatus,
    draftToRawFile,
} from "../app/content/studio.ts";

const PNG_1x1 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

test("mimeOf + isMediaFile", () => {
    expect(mimeOf("a.png")).toBe("image/png");
    expect(mimeOf("a.svg")).toBe("image/svg+xml");
    expect(mimeOf("a.webp")).toBe("image/webp");
    expect(isMediaFile("x.png")).toBe(true);
    expect(isMediaFile("x.md")).toBe(false);
});

test("mediaUrl + mediaGitPath", () => {
    expect(mediaUrl("images/a.png", "/media")).toBe("/media/images/a.png");
    expect(mediaGitPath("media/images/a.png", "public")).toBe(
        "public/media/images/a.png",
    );
});

test("media drafts become base64 RawFiles and skip conflict", () => {
    const api = createDbApi(openDb(":memory:"));
    const d = {
        id: "media:logo.png",
        path: "public/media/logo.png",
        status: DraftStatus.Created,
        base64: "AAEC",
    };
    expect(draftToRawFile(d)).toEqual({
        path: "public/media/logo.png",
        content: "AAEC",
        status: DraftStatus.Created,
        encoding: "base64",
    });
    expect(checkConflict(api, d)).toBeUndefined();
    api.close();
});

// ---- integration: scan + upload route ----

const ROOT = path.resolve("media-test-root");
const MEDIA = path.join(ROOT, "public", "media");
const DB = "media-test.db";
let api: DbApi;

beforeAll(async () => {
    await fs.rm(ROOT, { recursive: true, force: true });
    await fs.mkdir(path.join(MEDIA, "images"), { recursive: true });
    await fs.writeFile(
        path.join(MEDIA, "images", "a.png"),
        Buffer.from(PNG_1x1, "base64"),
    );
    await fs.writeFile(path.join(MEDIA, "logo.svg"), "<svg/>");
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
    api = createDbApi(openDb(DB));
});
afterAll(async () => {
    api.close();
    await fs.rm(ROOT, { recursive: true, force: true });
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
});

test("indexMedia scans and syncs the media table", async () => {
    const res = await indexMedia(api.media, { dir: MEDIA, baseUrl: "/media" });
    expect(res.upserted).toBe(2);
    const items = api.media.list();
    expect(items.map((m) => m.path).sort()).toEqual([
        "images/a.png",
        "logo.svg",
    ]);
    expect(items.find((m) => m.path === "images/a.png")!.mime).toBe(
        "image/png",
    );

    // delete one on disk → reindex prunes it
    await fs.rm(path.join(MEDIA, "logo.svg"));
    const res2 = await indexMedia(api.media, { dir: MEDIA, baseUrl: "/media" });
    expect(res2.deleted).toBe(1);
    expect(api.media.get("logo.svg")).toBe(null);
});

test("server upload route writes, indexes, and returns a base64 draft", async () => {
    const server = createStudioServer({
        ...loadServerConfig(),
        dbPath: DB,
        devMode: true,
        mediaDir: MEDIA,
        mediaBaseUrl: "/media",
        publicDir: "public",
    });
    try {
        const res = await server.fetch(
            new Request("http://localhost/_studio/api/media", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    path: "images/new.png",
                    base64: `data:image/png;base64,${PNG_1x1}`,
                }),
            }),
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.draft.path).toBe("public/media/images/new.png");
        expect(data.draft.status).toBe(DraftStatus.Created);
        expect(data.draft.base64).toBe(PNG_1x1); // data-URL prefix stripped
        expect(data.item.mime).toBe("image/png");
        // file was written to disk
        const onDisk = await fs.readFile(path.join(MEDIA, "images", "new.png"));
        expect(onDisk.byteLength).toBeGreaterThan(0);

        // list route reflects it
        const listRes = await server.fetch(
            new Request("http://localhost/_studio/api/media"),
        );
        const list = await listRes.json();
        expect(list.items.some((m: any) => m.path === "images/new.png")).toBe(
            true,
        );
    } finally {
        server.close();
    }
});

test("upload rejects non-media extensions", async () => {
    const server = createStudioServer({
        ...loadServerConfig(),
        dbPath: DB,
        devMode: true,
        mediaDir: MEDIA,
        mediaBaseUrl: "/media",
        publicDir: "public",
    });
    try {
        const res = await server.fetch(
            new Request("http://localhost/_studio/api/media", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ path: "evil.exe", base64: "AAEC" }),
            }),
        );
        expect(res.status).toBe(400);
    } finally {
        server.close();
    }
});
