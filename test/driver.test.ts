/**
 * Tests the SQLite driver abstraction. In this environment the backend is Bun;
 * we assert the common surface (exec/query/transaction/driver) works and that
 * an in-memory DB round-trips, regardless of which backend is selected.
 */
import { expect, test } from "bun:test";

import { openDatabase } from "../app/content/sqlite-driver.ts";

test("opens a db and reports a known driver", () => {
    const db = openDatabase(":memory:");
    expect(["bun", "node", "better-sqlite3"]).toContain(db.driver);
    db.close();
});

test("exec + query (get/all/run) round-trip", () => {
    const db = openDatabase(":memory:");
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)");
    db.query("INSERT INTO t (id, name) VALUES (?, ?)").run(1, "alpha");
    db.query("INSERT INTO t (id, name) VALUES (?, ?)").run(2, "beta");
    expect(db.query("SELECT name FROM t WHERE id = ?").get(1)).toEqual({
        name: "alpha",
    });
    expect(db.query("SELECT name FROM t ORDER BY id").all()).toEqual([
        { name: "alpha" },
        { name: "beta" },
    ]);
    expect(db.query("SELECT * FROM t WHERE id = ?").get(99)).toBe(null);
    db.close();
});

test("transaction commits as a unit", () => {
    const db = openDatabase(":memory:");
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY)");
    const insertMany = db.transaction((ids: number[]) => {
        for (const id of ids) db.query("INSERT INTO t (id) VALUES (?)").run(id);
    });
    insertMany([1, 2, 3]);
    expect(db.query("SELECT count(*) AS c FROM t").get()).toEqual({ c: 3 });
    db.close();
});
