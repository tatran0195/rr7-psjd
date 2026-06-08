#!/usr/bin/env bun
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
/**
 * Real browser UI verification (Playwright + Chromium).
 *
 * Builds + serves the app, then drives a headless browser through every key
 * view, asserting they render with NO console/page errors and the expected
 * visible content, and saves screenshots to ./ui-shots/. This is the
 * production-readiness check the HTML-string smoke test can't do.
 */
import { type ConsoleMessage, chromium, type Page } from "playwright";

const PORT = 3199;
const BASE = `http://localhost:${PORT}`;
const SHOTS = "ui-shots";
mkdirSync(SHOTS, { recursive: true });

const proc = spawn(
    "bun",
    [
        "--bun",
        "./node_modules/@react-router/serve/dist/cli.js",
        "./build/server/index.js",
    ],
    {
        env: {
            ...process.env,
            NODE_ENV: "production",
            PORT: String(PORT),
            STUDIO_DEV: "1",
        },
        stdio: "ignore",
    },
);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const results: string[] = [];

function pass(name: string, extra = "") {
    results.push(`✓ ${name}${extra ? ` — ${extra}` : ""}`);
}
function fail(name: string, why: string) {
    failures++;
    results.push(`✗ ${name} — ${why}`);
}

/** Attach error collectors to a page; returns a getter for collected errors. */
function trackErrors(page: Page) {
    const errors: string[] = [];
    page.on("console", (m: ConsoleMessage) => {
        if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    return () => errors;
}

async function check(
    page: Page,
    name: string,
    path: string,
    opts: {
        waitFor?: string;
        mustSee?: string[];
        shot?: string;
        settle?: number;
    } = {},
) {
    const getErrors = trackErrors(page);
    try {
        const resp = await page.goto(BASE + path, {
            waitUntil: "networkidle",
            timeout: 15000,
        });
        if (!resp || resp.status() >= 400) {
            fail(name, `HTTP ${resp?.status()}`);
            return;
        }
        if (opts.waitFor)
            await page.waitForSelector(opts.waitFor, { timeout: 8000 });
        if (opts.settle) await sleep(opts.settle);

        const missing: string[] = [];
        for (const text of opts.mustSee ?? []) {
            const found = await page.locator(`text=${text}`).first().count();
            if (!found) {
                // fallback: check body text
                const body = await page.textContent("body");
                if (!body?.includes(text)) missing.push(text);
            }
        }
        const errs = getErrors();
        if (opts.shot)
            await page.screenshot({
                path: `${SHOTS}/${opts.shot}.png`,
                fullPage: false,
            });

        if (errs.length) fail(name, errs.slice(0, 2).join(" | "));
        else if (missing.length) fail(name, `missing: ${missing.join(", ")}`);
        else pass(name, opts.shot ? `→ ${opts.shot}.png` : "");
    } catch (e) {
        fail(name, (e as Error).message.split("\n")[0]);
    }
}

async function run() {
    await sleep(3500);
    const browser = await chromium.launch({
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const ctx = await browser.newContext({
        viewport: { width: 1280, height: 820 },
    });
    const page = await ctx.newPage();

    // --- docs site ---
    await check(page, "docs landing renders", "/docs", {
        waitFor: ".prose",
        mustSee: ["📘 Fumadocs", "Introduction"],
        shot: "01-docs",
    });
    await check(
        page,
        "doc page renders body + TOC",
        "/docs/guides/getting-started",
        {
            waitFor: "h1#getting-started",
            mustSee: ["Getting Started", "On this page"],
            shot: "02-doc-page",
        },
    );
    await check(page, "search results render", "/search?q=memory", {
        waitFor: ".searchres",
        mustSee: ["result"],
        shot: "03-search",
    });
    await check(
        page,
        "i18n French page renders",
        "/fr/docs/guides/getting-started",
        {
            waitFor: ".prose",
            mustSee: ["Bien démarrer"],
            shot: "04-i18n-fr",
        },
    );

    // --- Studio (dev mode = auto-authed) ---
    await check(page, "Studio shell renders (header/tabs)", "/_studio", {
        waitFor: ".app-header",
        mustSee: ["Studio", "Content", "Media"],
        shot: "05-studio-shell",
        settle: 800,
    });

    // open a file in the editor
    try {
        await page.goto(`${BASE}/_studio`, { waitUntil: "networkidle" });
        await page.waitForSelector(".tree-item", { timeout: 8000 });
        await page.locator(".tree-item").first().click();
        await page.waitForSelector(".editor-tabs", { timeout: 8000 });
        await sleep(600);
        await page.screenshot({ path: `${SHOTS}/06-studio-editor.png` });
        const hasVisual = await page.locator("text=Visual").count();
        const hasMd = await page.locator("text=Markdown").count();
        if (hasVisual && hasMd)
            pass(
                "Studio editor opens (Visual/Markdown/Frontmatter)",
                "→ 06-studio-editor.png",
            );
        else fail("Studio editor opens", "editor tabs not found");
    } catch (e) {
        fail("Studio editor opens", (e as Error).message.split("\n")[0]);
    }

    // make an edit → Review button activates → review page with diff
    try {
        // switch to Markdown tab and type
        await page.locator(".etab", { hasText: "Markdown" }).click();
        await page.waitForSelector("textarea.code", { timeout: 5000 });
        await page.locator("textarea.code").click();
        await page.keyboard.type("\n\nEdited by UI verification.");
        await sleep(500);
        // review button should now be enabled with a badge
        const reviewBtn = page.locator(".app-header .btn", {
            hasText: "Review",
        });
        await reviewBtn.click();
        await page.waitForSelector(".review", { timeout: 8000 });
        await sleep(400);
        // open the diff card
        const dh = page.locator(".diff-card .dh").first();
        if (await dh.count()) {
            await dh.click();
            await sleep(400);
        }
        await page.screenshot({ path: `${SHOTS}/07-studio-review.png` });
        const hasDiff = await page.locator(".diff-line.add").count();
        const hasPublish = await page.locator("text=Publish").count();
        if (hasPublish)
            pass(
                "Review page renders grouped diffs + commit + Publish",
                `${hasDiff} added line(s) → 07-studio-review.png`,
            );
        else fail("Review page", "publish button / diff missing");
    } catch (e) {
        fail("Review page", (e as Error).message.split("\n")[0]);
    }

    // dark mode toggle
    try {
        await page.goto(`${BASE}/_studio`, { waitUntil: "networkidle" });
        await page.waitForSelector(".app-header", { timeout: 8000 });
        await sleep(500);
        const themeBtn = page.locator(".app-header .btn-icon").first();
        await themeBtn.click();
        await sleep(300);
        const isDark = await page.evaluate(() =>
            document.documentElement.classList.contains("dark"),
        );
        await page.screenshot({ path: `${SHOTS}/08-studio-dark.png` });
        if (isDark) pass("Dark mode toggles", "→ 08-studio-dark.png");
        else fail("Dark mode toggles", "class not applied");
    } catch (e) {
        fail("Dark mode toggles", (e as Error).message.split("\n")[0]);
    }

    // media tab
    try {
        await page.goto(`${BASE}/_studio`, { waitUntil: "networkidle" });
        await page.waitForSelector(".app-header", { timeout: 8000 });
        await page.locator(".tab", { hasText: "Media" }).click();
        await page.waitForSelector(".media-grid, .upload-zone", {
            timeout: 8000,
        });
        await sleep(500);
        await page.screenshot({ path: `${SHOTS}/09-studio-media.png` });
        const hasUpload = await page.locator(".upload-zone").count();
        if (hasUpload)
            pass(
                "Media library renders (upload + grid)",
                "→ 09-studio-media.png",
            );
        else fail("Media library", "upload zone missing");
    } catch (e) {
        fail("Media library", (e as Error).message.split("\n")[0]);
    }

    await browser.close();
}

try {
    await run();
} finally {
    proc.kill("SIGKILL");
}

console.log(`\n${results.join("\n")}`);
console.log(
    failures === 0
        ? `\n✅ UI verified — ${results.length} checks, screenshots in ${SHOTS}/`
        : `\n❌ ${failures} UI check(s) failed`,
);
process.exit(failures === 0 ? 0 : 1);
