/**
 * SQLite driver abstraction — picks a backend at runtime so the content layer
 * works across runtimes, mirroring nuxt/content's connector approach:
 *
 *   1. Bun           → `bun:sqlite`        (built-in)
 *   2. Node 22+      → `node:sqlite`       (built-in DatabaseSync)
 *   3. older Node    → `better-sqlite3`    (optional dep, if installed)
 *
 * Only a tiny surface is needed: exec, query→{get,all,run}, transaction.
 * Imports are dynamic so parsing under one runtime never fails on another's
 * built-in module.
 */

export interface Statement {
    get(...params: unknown[]): any;
    all(...params: unknown[]): any[];
    run(...params: unknown[]): unknown;
}

export interface SqliteDatabase {
    exec(sql: string): void;
    query(sql: string): Statement;
    /** wrap a function in a transaction; returns a callable like bun:sqlite */
    transaction<A extends unknown[]>(
        fn: (...args: A) => void,
    ): (...args: A) => void;
    close(): void;
    /** which backend is in use (for diagnostics) */
    readonly driver: "bun" | "node" | "better-sqlite3";
}

import { createRequire } from "node:module";

const require_ = createRequire(import.meta.url);
const isBun = typeof (globalThis as any).Bun !== "undefined";

export function openDatabase(filename: string): SqliteDatabase {
    if (isBun) return openBun(filename);
    // Node: prefer the built-in node:sqlite (22+), else better-sqlite3.
    if (hasNodeSqlite()) return openNodeSqlite(filename);
    if (hasBetterSqlite()) return openBetterSqlite(filename);
    throw new Error(
        "No SQLite driver available. Use Bun (bun:sqlite), Node 22+ (node:sqlite), " +
            "or install `better-sqlite3` for older Node.",
    );
}

function hasNodeSqlite(): boolean {
    try {
        require_("node:sqlite");
        return true;
    } catch {
        return false;
    }
}
function hasBetterSqlite(): boolean {
    try {
        require_.resolve("better-sqlite3");
        return true;
    } catch {
        return false;
    }
}

function openBun(filename: string): SqliteDatabase {
    // dynamic require keeps Node from trying to resolve bun:sqlite
    const { Database } = require_("bun:sqlite");
    const db = new Database(filename, { create: true });
    return {
        driver: "bun",
        exec: (sql) => db.exec(sql),
        query: (sql) => {
            const stmt = db.query(sql);
            return {
                get: (...p: unknown[]) => stmt.get(...p) ?? null,
                all: (...p: unknown[]) => stmt.all(...p),
                run: (...p: unknown[]) => stmt.run(...p),
            };
        },
        transaction: (fn) => db.transaction(fn) as never,
        close: () => db.close(),
    };
}

function openNodeSqlite(filename: string): SqliteDatabase {
    const { DatabaseSync } = require_("node:sqlite");
    const db = new DatabaseSync(filename);
    return {
        driver: "node",
        exec: (sql) => db.exec(sql),
        query: (sql) => {
            const stmt = db.prepare(sql);
            return {
                get: (...p: unknown[]) => stmt.get(...p) ?? null,
                all: (...p: unknown[]) => stmt.all(...p),
                run: (...p: unknown[]) => stmt.run(...p),
            };
        },
        transaction: ((fn: (...a: unknown[]) => void) =>
            manualTx(db, fn)) as never,
        close: () => db.close(),
    };
}

function openBetterSqlite(filename: string): SqliteDatabase {
    const Database = require_("better-sqlite3");
    const db = new Database(filename);
    return {
        driver: "better-sqlite3",
        exec: (sql) => db.exec(sql),
        query: (sql) => {
            const stmt = db.prepare(sql);
            return {
                get: (...p: unknown[]) => stmt.get(...p) ?? null,
                all: (...p: unknown[]) => stmt.all(...p),
                run: (...p: unknown[]) => stmt.run(...p),
            };
        },
        // better-sqlite3 has a native transaction() helper.
        transaction: (fn) => db.transaction(fn) as never,
        close: () => db.close(),
    };
}

/** BEGIN/COMMIT/ROLLBACK wrapper for drivers without a tx helper (node:sqlite). */
function manualTx(
    db: { exec(sql: string): void },
    fn: (...a: unknown[]) => void,
) {
    return (...args: unknown[]) => {
        db.exec("BEGIN");
        try {
            fn(...args);
            db.exec("COMMIT");
        } catch (e) {
            db.exec("ROLLBACK");
            throw e;
        }
    };
}
