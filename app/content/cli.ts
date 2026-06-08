#!/usr/bin/env bun
/**
 * CLI for the prototype.
 *
 *   bun run src/cli.ts index            # build/refresh content.db
 *   bun run src/cli.ts index --force    # reparse everything
 *   bun run src/cli.ts stats            # show DB stats
 *   bun run src/cli.ts tree             # print the page tree (loader parity)
 *   bun run src/cli.ts query <slug...>  # get one page's metadata + rendered body
 *   bun run src/cli.ts search "<text>"  # FTS5 search
 *   bun run src/cli.ts render <slug...> # render body HTML from SQLite (lazy)
 *   bun run src/cli.ts watch            # incremental re-index on file changes
 */
import path from "node:path";

import {
    collections,
    DB_PATH,
    i18n,
    MEDIA_BASE_URL,
    MEDIA_DIR,
    ROOT,
} from "./config.ts";
import { createDbApi, openDb } from "./db.ts";
import { index } from "./indexer.ts";
import { buildPageTree, getPage, renderBody, sqliteSource } from "./source.ts";

const [cmd, ...args] = process.argv.slice(2);

async function withDb<T>(
    fn: (api: ReturnType<typeof createDbApi>) => T | Promise<T>,
): Promise<T> {
    const db = openDb(DB_PATH);
    const api = createDbApi(db);
    try {
        return await fn(api);
    } finally {
        api.close();
    }
}

async function runIndex(force: boolean) {
    await withDb(async (api) => {
        const res = await index(api, {
            root: ROOT,
            collections,
            force,
            media: { dir: MEDIA_DIR, baseUrl: MEDIA_BASE_URL },
            i18n,
            onProgress: ({ collection, done, total }) => {
                process.stdout.write(
                    `\r  indexing ${collection}: ${done}/${total}   `,
                );
            },
        });
        process.stdout.write("\n");
        console.log(
            `✓ indexed: scanned=${res.scanned} upserted=${res.upserted} skipped=${res.skipped} deleted=${res.deleted}` +
                (res.media
                    ? ` | media: +${res.media.upserted}/-${res.media.deleted}`
                    : "") +
                ` in ${res.durationMs.toFixed(1)}ms`,
        );
        api.setMeta("last_index", String(Date.now()));
    });
}

function printTree(node: any, indent = 0) {
    if (node.name !== "root") {
        const pad = "  ".repeat(indent);
        console.log(
            `${pad}${node.type === "folder" ? "📁" : "📄"} ${node.name}${node.url ? `  →  ${node.url}` : ""}`,
        );
    }
    for (const child of node.children ?? [])
        printTree(child, node.name === "root" ? 0 : indent + 1);
}

switch (cmd) {
    case "index":
        await runIndex(args.includes("--force"));
        break;

    case "stats":
        await withDb((api) => {
            const docs = api.listPages("docs").length;
            const metas = api.listMetas("docsMeta").length;
            const last = api.getMeta("last_index");
            console.log(`DB: ${path.resolve(DB_PATH)}`);
            console.log(`  pages: ${docs}`);
            console.log(`  meta : ${metas}`);
            console.log(
                `  last index: ${last ? new Date(Number(last)).toISOString() : "never"}`,
            );
        });
        break;

    case "media":
        await withDb((api) => {
            const items = api.media.list();
            console.log(`media library (${items.length} item(s)):`);
            for (const m of items) {
                console.log(
                    `  🖼  ${m.path}  →  ${m.url}  (${m.mime}, ${(m.size / 1024).toFixed(1)} KB)`,
                );
            }
        });
        break;

    case "tree":
        await withDb((api) => {
            const source = sqliteSource(api, "docs");
            printTree(buildPageTree(source, "/docs"));
        });
        break;

    case "query":
        await withDb((api) => {
            const source = sqliteSource(api, "docs");
            const page = getPage(source, args);
            if (!page) {
                console.log(`no page at slug: ${args.join("/")}`);
                return;
            }
            const body = page.data.body!();
            console.log("path:", page.path);
            console.log("slugs:", JSON.stringify(page.slugs));
            console.log("title:", page.data.title);
            console.log("description:", page.data.description);
            console.log("toc:", JSON.stringify(page.data.toc!(), null, 2));
            console.log("\n--- rendered body (lazy, from SQLite) ---\n");
            console.log(body.html);
        });
        break;

    case "render":
        await withDb((api) => {
            const id = `docs:${args.join("/")}`;
            console.log(renderBody(api, id, true).html);
        });
        break;

    case "search":
        await withDb((api) => {
            const q = args.join(" ");
            const results = api.search("docs", q, {
                limit: 10,
                snippet: { columns: ["content"] },
            });
            console.log(
                `search "${q}" → ${results.length} section result(s):\n`,
            );
            for (const r of results) {
                const crumb = r.titles.length
                    ? `${r.titles.join(" › ")} › `
                    : "";
                console.log(
                    `  📄 ${crumb}${r.title}  (${r.id})  [h${r.level}, rank ${r.rank.toFixed(2)}]`,
                );
                if (r.snippets?.content)
                    console.log(
                        `     ${r.snippets.content.replace(/\n/g, " ")}`,
                    );
                console.log();
            }
        });
        break;

    case "watch": {
        const { watchContent } = await import("./watcher.ts");
        const db = openDb(DB_PATH);
        const api = createDbApi(db);
        const res = await index(api, { root: ROOT, collections, force: false });
        console.log(
            `✓ initial index: upserted=${res.upserted} skipped=${res.skipped} in ${res.durationMs.toFixed(0)}ms`,
        );
        console.log(
            "👀 watching content for changes (chokidar) — Ctrl+C to stop...",
        );
        const w = watchContent(api, {
            root: ROOT,
            collections,
            onReindex: ({ trigger, upserted, deleted, ms }) =>
                console.log(
                    `↻ ${trigger} → reindexed (upserted=${upserted} deleted=${deleted}) in ${ms}ms`,
                ),
        });
        const shutdown = async () => {
            await w.close();
            api.close();
            process.exit(0);
        };
        process.on("SIGINT", shutdown);
        process.on("SIGTERM", shutdown);
        await new Promise(() => {});
        break;
    }

    default:
        console.log(`Unknown command: ${cmd ?? "(none)"}
Usage:
  bun run src/cli.ts index [--force]
  bun run src/cli.ts stats
  bun run src/cli.ts tree
  bun run src/cli.ts query <slug...>
  bun run src/cli.ts render <slug...>
  bun run src/cli.ts search "<text>"
  bun run src/cli.ts watch`);
        process.exit(1);
}
