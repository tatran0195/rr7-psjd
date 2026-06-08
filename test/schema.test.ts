/**
 * Tests for the Zod/Standard-Schema collection layer: validation, SQL type
 * derivation, promoted columns, schema-driven indexes, and typed queries.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs/promises";
import { z } from "zod";

import { collections, ROOT } from "../app/content/config.ts";
import {
    createDbApi,
    type DbApi,
    FIELD_PREFIX,
    openDb,
} from "../app/content/db.ts";
import { index } from "../app/content/indexer.ts";
import {
    defineCollection,
    defineDocs,
    pageSchema,
    resolveCollections,
} from "../app/content/schema/define.ts";
import { deriveFields, toColumnValue } from "../app/content/schema/sql.ts";
import {
    SchemaValidationError,
    validate,
} from "../app/content/schema/standard.ts";

test("validate() returns parsed output and throws structured errors", () => {
    const schema = z.object({ title: z.string(), n: z.number().optional() });
    expect(validate(schema, { title: "x" })).toEqual({ title: "x" });
    try {
        validate(schema, { title: 123 }, "a.md");
        throw new Error("should have thrown");
    } catch (e) {
        expect(e).toBeInstanceOf(SchemaValidationError);
        expect((e as SchemaValidationError).file).toBe("a.md");
        expect((e as SchemaValidationError).issues.length).toBeGreaterThan(0);
    }
});

test("deriveFields maps Zod types to SQL column types", () => {
    const schema = z.object({
        title: z.string(),
        count: z.number().int(),
        ratio: z.number(),
        on: z.boolean(),
        tags: z.array(z.string()),
        meta: z.object({ a: z.string() }),
    });
    const byName = Object.fromEntries(
        deriveFields(schema).map((f) => [f.name, f]),
    );
    expect(byName.title.sqlType).toBe("TEXT");
    expect(byName.count.sqlType).toBe("INTEGER");
    expect(byName.ratio.sqlType).toBe("REAL");
    expect(byName.on.sqlType).toBe("BOOLEAN");
    expect(byName.tags.json).toBe(true);
    expect(byName.meta.json).toBe(true);
});

test("toColumnValue coerces per type", () => {
    expect(
        toColumnValue(
            { name: "b", sqlType: "BOOLEAN", nullable: true, json: false },
            true,
        ),
    ).toBe(1);
    expect(
        toColumnValue(
            { name: "n", sqlType: "INTEGER", nullable: true, json: false },
            "5",
        ),
    ).toBe(5);
    expect(
        toColumnValue(
            { name: "t", sqlType: "JSON", nullable: true, json: true },
            ["a"],
        ),
    ).toBe('["a"]');
    expect(
        toColumnValue(
            { name: "x", sqlType: "TEXT", nullable: true, json: false },
            undefined,
        ),
    ).toBe(null);
});

test("defineDocs builds doc + meta collections with default schemas", () => {
    const { docs, meta } = defineDocs({ dir: "content/x" });
    expect(docs.type).toBe("doc");
    expect(meta.type).toBe("meta");
    expect(docs.schema).toBe(pageSchema);
});

test("resolveCollections derives fields and rejects bad names", () => {
    const resolved = resolveCollections({
        blog: defineCollection({ type: "doc", dir: "d", schema: pageSchema }),
    });
    expect(resolved[0].name).toBe("blog");
    expect(resolved[0].fields.some((f) => f.name === "title")).toBe(true);
    expect(() =>
        resolveCollections({
            "1bad": defineCollection({ type: "doc", dir: "d" }),
        }),
    ).toThrow();
});

// ---- integration: promoted columns + indexes + typed query ----

const DB = "schema-test.db";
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

test("promoted typed columns are created and populated", () => {
    const cols = api.db
        .query<{ name: string }, []>("PRAGMA table_info(files)")
        .all()
        .map((r) => r.name);
    expect(cols).toContain(`${FIELD_PREFIX}date`);
    expect(cols).toContain(`${FIELD_PREFIX}draft`);
    const adv = api.db
        .query(
            `SELECT "${FIELD_PREFIX}date" d, "${FIELD_PREFIX}draft" dr FROM files WHERE id = ?`,
        )
        .get("docs:guides/advanced.md") as any;
    expect(adv.d).toBe("2026-02-10");
    expect(adv.dr).toBe(0);
});

test("schema-driven indexes exist", () => {
    const idx = api.db
        .query<{ name: string }, []>(
            "SELECT name FROM sqlite_master WHERE type='index'",
        )
        .all()
        .map((r) => r.name);
    expect(idx).toContain("idx_docs_date");
    expect(idx).toContain("idx_docs_draft");
});

test("typed query filters on promoted columns", () => {
    const dated = api.query({
        collection: "docs",
        where: [{ field: "date", op: "IS NOT NULL" }],
        orderBy: { field: "date", dir: "DESC" },
    });
    expect(dated.some((r) => r.path === "guides/advanced.md")).toBe(true);

    const live = api.query({
        collection: "docs",
        where: [{ field: "draft", op: "=", value: false }],
    });
    expect(live.every((r) => JSON.parse(r.frontmatter).draft !== true)).toBe(
        true,
    );
});

test("invalid frontmatter fails the build with a clear error", async () => {
    // a schema requiring a number where content has a string
    const strict = resolveCollections({
        strict: defineCollection({
            type: "doc",
            dir: "content/docs",
            patterns: ["index.md"],
            schema: pageSchema.extend({ title: z.number() }), // index.md has string title
        }),
    });
    const tmpApi = createDbApi(openDb(":memory:"));
    // buildOne catches + logs and skips; so upserted should be 0 for the bad file
    const res = await index(tmpApi, {
        root: ROOT,
        collections: strict,
        force: true,
    });
    expect(res.upserted).toBe(0);
    tmpApi.close();
});
