/**
 * Tests for the browser WASM SQLite tier.
 *
 * We can't load the sql.js WASM binary in this sandbox, so we verify the
 * ClientContentDB SQL against the REAL dump using a sql.js-compatible adapter
 * backed by our SQLite driver. This proves the dump is loadable and the
 * client-side queries (page list, getPage, section search) return correct data.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
    ClientContentDB,
    type InitSqlJs,
    type SqlJsStatic,
} from "../app/content/client-db/client.ts";
import { readDumpBytes } from "../app/content/client-db/dump.ts";
import { collections, ROOT } from "../app/content/config.ts";
import { createDbApi, openDb } from "../app/content/db.ts";
import { index } from "../app/content/indexer.ts";
import { openDatabase } from "../app/content/sqlite-driver.ts";

const DB = "clientdb-test.db";
const DUMP = "clientdb-dump.db";
let dumpBytes: Uint8Array;

beforeAll(async () => {
    for (const f of [DB, DUMP])
        for (const s of ["", "-wal", "-shm"])
            await fs.rm(f + s, { force: true });
    const api = createDbApi(openDb(DB));
    await index(api, { root: ROOT, collections, force: true });
    dumpBytes = readDumpBytes(api.db, DB);
    api.close();
});
afterAll(async () => {
    for (const f of [DB, DUMP])
        for (const s of ["", "-wal", "-shm"])
            await fs.rm(f + s, { force: true });
});

/** Minimal sql.js-compatible factory backed by our native driver (test only). */
const fakeInitSqlJs: InitSqlJs = async (): Promise<SqlJsStatic> => {
    return {
        Database: class {
            private db = (() => {
                writeFileSync(DUMP, Buffer.from(dumpBytes));
                return openDatabase(DUMP);
            })();
            exec() {
                return [];
            }
            prepare(sql: string) {
                const stmt = this.db.query(sql);
                let rows: Record<string, unknown>[] = [];
                let i = 0;
                return {
                    bind: (params: unknown[]) => {
                        rows = stmt.all(...params) as Record<string, unknown>[];
                        i = 0;
                    },
                    step: () => i < rows.length,
                    getAsObject: () => rows[i++],
                    free: () => {},
                };
            }
            close() {
                this.db.close();
            }
        } as never,
    };
};

test("dump is a valid SQLite file", () => {
    const magic = new TextDecoder().decode(dumpBytes.slice(0, 16));
    expect(magic.startsWith("SQLite format 3")).toBe(true);
    expect(dumpBytes.byteLength).toBeGreaterThan(0);
});

test("ClientContentDB lists pages from the dump", async () => {
    const cdb = await ClientContentDB.load({
        initSqlJs: fakeInitSqlJs,
        dumpUrl: "unused",
        bytes: dumpBytes,
    });
    const pages = cdb.listPages("docs");
    expect(pages.length).toBeGreaterThanOrEqual(4);
    expect(pages.some((p) => p.path === "index.md")).toBe(true);
    cdb.close();
});

test("ClientContentDB.getPage resolves by slug", async () => {
    const cdb = await ClientContentDB.load({
        initSqlJs: fakeInitSqlJs,
        dumpUrl: "unused",
        bytes: dumpBytes,
    });
    const page = cdb.getPage(["guides", "getting-started"], "docs");
    expect(page).toBeTruthy();
    expect(page!.frontmatter.title).toBe("Getting Started");
    expect(page!.content_md).toContain("Getting Started");
    cdb.close();
});

test("ClientContentDB.search runs section search client-side", async () => {
    const cdb = await ClientContentDB.load({
        initSqlJs: fakeInitSqlJs,
        dumpUrl: "unused",
        bytes: dumpBytes,
    });
    const results = cdb.search("memory", "docs");
    expect(results.length).toBeGreaterThan(0);
    expect(typeof results[0].level).toBe("number");
    expect(Array.isArray(results[0].titles)).toBe(true);
    // ranking: lower (more negative) rank first
    for (let i = 1; i < results.length; i++) {
        expect(results[i].rank).toBeGreaterThanOrEqual(results[i - 1].rank);
    }
    cdb.close();
});

// Real sql.js WASM (the genuine library). Skips if sql.js isn't installed.
test("ClientContentDB works with REAL sql.js WASM", async () => {
    // sql.js lives in the RR app's node_modules; resolve absolutely from here.
    const sqlJsDir = new URL("../node_modules/sql.js/dist/", import.meta.url);
    const jsPath = new URL("sql-wasm.js", sqlJsDir).href;
    const wasmPath = fileURLToPath(new URL("sql-wasm.wasm", sqlJsDir));
    let initSqlJs: InitSqlJs | null = null;
    for (const spec of [jsPath, "sql.js"]) {
        try {
            const mod: any = await import(spec);
            initSqlJs = (mod.default ?? mod) as InitSqlJs;
            break;
        } catch {
            /* try next */
        }
    }
    if (!initSqlJs) {
        console.warn("  (skipped: sql.js not resolvable in this context)");
        return;
    }
    const cdb = await ClientContentDB.load({
        initSqlJs: () => initSqlJs!({ locateFile: () => wasmPath }),
        dumpUrl: "unused",
        bytes: dumpBytes,
    });
    expect(cdb.listPages("docs").length).toBeGreaterThanOrEqual(4);
    expect(cdb.getPage(["guides", "getting-started"])?.frontmatter.title).toBe(
        "Getting Started",
    );
    const res = cdb.search("memory", "docs");
    expect(res.length).toBeGreaterThan(0);
    cdb.close();
});
