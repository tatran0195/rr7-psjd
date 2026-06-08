/**
 * Browser-only helper: lazily load the WASM SQLite client (sql.js) + the dump
 * served at /_studio/api/db-dump, then run queries fully client-side.
 *
 * Caches the dump in IndexedDB keyed by the manifest version (etag) so repeat
 * visits skip the download — the nuxt/content client-DB pattern.
 *
 * sql.js is an OPTIONAL dependency: if it's not installed, callers should fall
 * back to the server `/search` route (the docs site already works without this).
 */
import { ClientContentDB, type InitSqlJs } from "~/content/client-db/client.ts";

const DUMP_URL = "/_studio/api/db-dump";
const MANIFEST_URL = "/_studio/api/db-manifest";
const IDB_NAME = "fumadocs-client-db";
const STORE = "dump";

let _dbPromise: Promise<ClientContentDB | null> | null = null;

/** Returns a loaded client DB, or null if sql.js isn't available. */
export function getClientDB(): Promise<ClientContentDB | null> {
    if (typeof window === "undefined") return Promise.resolve(null);
    if (!_dbPromise) _dbPromise = load();
    return _dbPromise;
}

async function load(): Promise<ClientContentDB | null> {
    let initSqlJs: InitSqlJs;
    let wasmUrl: string | undefined;
    try {
        // sql.js is bundled (code-split); loaded lazily only when search is used.
        const mod: any = await import("sql.js");
        initSqlJs = (mod.default ?? mod) as InitSqlJs;
        // the wasm binary is copied to /public/sql-wasm.wasm by `bun run wasm`
        wasmUrl = "/sql-wasm.wasm";
    } catch {
        return null; // graceful: caller falls back to the server search route
    }

    const manifest = await fetch(MANIFEST_URL)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    const version = manifest?.version ?? "live";

    let bytes = await idbGet(version);
    if (!bytes) {
        bytes = new Uint8Array(await (await fetch(DUMP_URL)).arrayBuffer());
        await idbPut(version, bytes).catch(() => {});
    }

    return ClientContentDB.load({
        initSqlJs,
        wasmUrl,
        dumpUrl: DUMP_URL,
        bytes,
    });
}

// --- tiny IndexedDB cache (version → bytes) ---
function idb(): Promise<IDBDatabase> {
    return new Promise((res, rej) => {
        const r = indexedDB.open(IDB_NAME, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
    });
}
async function idbGet(key: string): Promise<Uint8Array | null> {
    const db = await idb();
    return new Promise((res) => {
        const tx = db
            .transaction(STORE, "readonly")
            .objectStore(STORE)
            .get(key);
        tx.onsuccess = () => res((tx.result as Uint8Array) ?? null);
        tx.onerror = () => res(null);
    });
}
async function idbPut(key: string, val: Uint8Array): Promise<void> {
    const db = await idb();
    return new Promise((res, rej) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(val, key);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
    });
}
