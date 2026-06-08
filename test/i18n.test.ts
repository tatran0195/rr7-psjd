/**
 * i18n tests: locale path parsing (suffix + dir), localizePath inverse, and
 * locale-aware source resolution with fallback to the default locale.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs/promises";
import path from "node:path";

import type { I18nConfig } from "../app/content/config.ts";
import { createDbApi, type DbApi, openDb } from "../app/content/db.ts";
import {
    localizePath,
    normalizeLocale,
    parseLocale,
} from "../app/content/i18n.ts";
import { index } from "../app/content/indexer.ts";
import {
    defineCollection,
    pageSchema,
    resolveCollections,
} from "../app/content/schema/define.ts";
import { getPage, sqliteSource } from "../app/content/source.ts";

const suffix: I18nConfig = {
    defaultLocale: "en",
    locales: ["en", "fr", "zh"],
    parser: "suffix",
};
const dir: I18nConfig = {
    defaultLocale: "en",
    locales: ["en", "fr"],
    parser: "dir",
};

test("parseLocale (suffix)", () => {
    expect(parseLocale("guides/intro.fr.md", suffix)).toEqual({
        locale: "fr",
        basePath: "guides/intro.md",
    });
    expect(parseLocale("guides/intro.md", suffix)).toEqual({
        locale: null,
        basePath: "guides/intro.md",
    });
    expect(parseLocale("guides/intro.en.md", suffix)).toEqual({
        locale: null,
        basePath: "guides/intro.en.md",
    });
    expect(parseLocale("a.xx.md", suffix)).toEqual({
        locale: null,
        basePath: "a.xx.md",
    }); // unknown locale
});

test("parseLocale (dir)", () => {
    expect(parseLocale("fr/intro.md", dir)).toEqual({
        locale: "fr",
        basePath: "intro.md",
    });
    expect(parseLocale("intro.md", dir)).toEqual({
        locale: null,
        basePath: "intro.md",
    });
});

test("localizePath is the inverse", () => {
    expect(localizePath("guides/intro.md", "fr", suffix)).toBe(
        "guides/intro.fr.md",
    );
    expect(localizePath("guides/intro.md", "en", suffix)).toBe(
        "guides/intro.md",
    );
    expect(localizePath("intro.md", "fr", dir)).toBe("fr/intro.md");
});

test("normalizeLocale falls back to default", () => {
    expect(normalizeLocale("fr", suffix)).toBe("fr");
    expect(normalizeLocale("xx", suffix)).toBe("en");
    expect(normalizeLocale(undefined, suffix)).toBe("en");
});

// ---- integration: locale-aware source with fallback ----

const ROOT = path.resolve("i18n-test-root");
const DB = "i18n-test.db";
let api: DbApi;
const collections = resolveCollections({
    docs: defineCollection({
        type: "doc",
        dir: "content",
        patterns: ["**/*.md"],
        schema: pageSchema,
    }),
});

beforeAll(async () => {
    await fs.rm(ROOT, { recursive: true, force: true });
    await fs.mkdir(path.join(ROOT, "content"), { recursive: true });
    await fs.writeFile(
        path.join(ROOT, "content", "a.md"),
        "---\ntitle: Alpha EN\n---\n# Alpha\n",
    );
    await fs.writeFile(
        path.join(ROOT, "content", "a.fr.md"),
        "---\ntitle: Alpha FR\n---\n# Alpha\n",
    );
    await fs.writeFile(
        path.join(ROOT, "content", "b.md"),
        "---\ntitle: Beta EN\n---\n# Beta\n",
    ); // EN only
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
    api = createDbApi(openDb(DB));
    await index(api, { root: ROOT, collections, force: true, i18n: suffix });
});
afterAll(async () => {
    api.close();
    await fs.rm(ROOT, { recursive: true, force: true });
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
});

test("locale-aware resolution: translated page wins, missing falls back", () => {
    const fr = sqliteSource(api, "docs", { locale: "fr", defaultLocale: "en" });
    expect(getPage(fr, ["a"])?.data.title).toBe("Alpha FR"); // translated
    expect(getPage(fr, ["b"])?.data.title).toBe("Beta EN"); // fallback to default

    const en = sqliteSource(api, "docs", { locale: "en", defaultLocale: "en" });
    expect(getPage(en, ["a"])?.data.title).toBe("Alpha EN");
});

test("default locale view does not include localized variants twice", () => {
    const en = sqliteSource(api, "docs", { locale: "en", defaultLocale: "en" });
    const paths = en
        .files()
        .filter((f) => f.type === "page")
        .map((f) => f.path);
    // a.md and b.md only (a.fr.md shares path "a.md" but is excluded for en)
    expect(paths.sort()).toEqual(["a.md", "b.md"]);
});
