/**
 * Server-side: produce a self-contained SQLite dump to ship to the browser.
 *
 * This is nuxt/content's "client database" idea: at build/serve time we emit the
 * SQLite file; the browser downloads it once and runs queries locally via WASM
 * (sql.js), so client-side navigation/search needs zero server round-trips.
 *
 * WAL mode keeps recent writes in a side file, so we checkpoint into the main DB
 * before reading the bytes.
 */
import { readFileSync } from "node:fs";

import type { SqliteDatabase } from "../sqlite-driver.ts";

/** Checkpoint WAL → main file so the on-disk bytes are complete. */
export function checkpoint(db: SqliteDatabase): void {
    try {
        db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
        /* ignore if not in WAL */
    }
}

/** Read the full SQLite file as bytes (after checkpoint). */
export function readDumpBytes(db: SqliteDatabase, dbPath: string): Uint8Array {
    checkpoint(db);
    return new Uint8Array(readFileSync(dbPath));
}

/**
 * A small manifest the client uses to validate/version the dump (so it can cache
 * and re-download only when content changed). The hash is the build's last index.
 */
export interface DumpManifest {
    version: string;
    bytes: number;
    builtAt: number;
}

export function dumpManifest(bytes: Uint8Array, builtAt: number): DumpManifest {
    return { version: String(builtAt), bytes: bytes.byteLength, builtAt };
}
