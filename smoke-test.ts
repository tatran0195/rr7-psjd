#!/usr/bin/env bun
/**
 * End-to-end smoke test for the built RR7 app: builds content, starts the
 * production server under Bun, hits every route, asserts, and exits non-zero on
 * failure. Run: `bun run smoke-test.ts` (after `bun run build`).
 */
import { spawn } from "node:child_process";

const PORT = 3099;
const base = `http://localhost:${PORT}`;

const proc = spawn(
    "bun",
    [
        "--bun",
        "./node_modules/@react-router/serve/dist/cli.js",
        "./build/server/index.js",
    ],
    {
        env: { ...process.env, NODE_ENV: "production", PORT: String(PORT) },
        stdio: "ignore",
    },
);

function sleep(ms: number) {
    return new Promise((r) => setTimeout(r, ms));
}

let failures = 0;
async function check(
    name: string,
    path: string,
    expectStatus: number,
    mustContain?: string,
) {
    try {
        const res = await fetch(base + path, { redirect: "manual" });
        const body = mustContain ? await res.text() : "";
        const ok =
            res.status === expectStatus &&
            (!mustContain || body.includes(mustContain));
        console.log(
            `${ok ? "✓" : "✗"} ${name} — HTTP ${res.status}${mustContain ? ` (contains "${mustContain}": ${body.includes(mustContain)})` : ""}`,
        );
        if (!ok) failures++;
    } catch (e) {
        console.log(`✗ ${name} — ${(e as Error).message}`);
        failures++;
    }
}

try {
    await sleep(3500);
    await check("home redirect", "/", 302);
    await check("docs landing", "/docs", 200, "📘 Fumadocs");
    await check("docs landing body", "/docs", 200, '<h1 id="introduction">');
    await check(
        "doc page",
        "/docs/guides/getting-started",
        200,
        '<h1 id="getting-started">',
    );
    await check(
        "doc page TOC",
        "/docs/guides/getting-started",
        200,
        "On this page",
    );
    await check("search", "/search?q=memory", 200, "<mark>memory</mark>");
    await check("404", "/docs/does/not/exist", 404);
    await check("studio UI", "/_studio", 200, "Fumadocs Studio");
    await check(
        "studio UI: Nuxt-style design tokens",
        "/_studio",
        200,
        "--green-400:#00DC82",
    );
    await check(
        "studio UI: app shell (header/tabs/review/diff)",
        "/_studio",
        200,
        "function renderReview",
    );
    await check("studio API", "/_studio/api/content", 200, '"pages"');
    await check(
        "client DB manifest",
        "/_studio/api/db-manifest",
        200,
        '"version"',
    );
    await check(
        "client DB dump (WASM tier)",
        "/_studio/api/db-dump",
        200,
        "SQLite format 3",
    );
    await check("media list API", "/_studio/api/media", 200, '"items"');
    await check("media file served", "/media/images/pixel.png", 200);
    await check(
        "visual editor route",
        "/edit/guides/getting-started",
        200,
        "pm-toolbar",
    );
    await check(
        "i18n: /fr/docs (fallback index)",
        "/fr/docs",
        200,
        "locale-switch",
    );
    await check(
        "i18n: French translated page",
        "/fr/docs/guides/getting-started",
        200,
        "Bien démarrer",
    );
    await check("i18n: Chinese translated index", "/zh/docs", 200, "介绍");
} finally {
    proc.kill("SIGKILL");
}

console.log(
    failures === 0
        ? "\n✅ all smoke checks passed"
        : `\n❌ ${failures} check(s) failed`,
);
process.exit(failures === 0 ? 0 : 1);
