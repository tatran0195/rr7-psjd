/**
 * Dev content watcher (chokidar) — live-reloads content into SQLite.
 *
 * Watches the collection directories and re-runs the incremental indexer
 * (debounced) when files change, so a running dev server (RR7 loaders read
 * content.db fresh per request) reflects edits without a manual rebuild.
 * Mirrors fumadocs/nuxt-content dev mode + @fumadocs/local-md's dev server.
 */

import path from "node:path";
import chokidar from "chokidar";

import type { DbApi } from "./db.ts";
import { index } from "./indexer.ts";
import type { ResolvedCollection } from "./schema/define.ts";

export interface WatchOptions {
    root: string;
    collections: ResolvedCollection[];
    /** debounce window in ms */
    debounce?: number;
    onReindex?: (info: {
        trigger: string;
        upserted: number;
        deleted: number;
        ms: number;
    }) => void;
}

export interface ContentWatcher {
    close(): Promise<void>;
}

export function watchContent(api: DbApi, opts: WatchOptions): ContentWatcher {
    const { root, collections, debounce = 120 } = opts;

    // unique, absolute collection dirs
    const dirs = [
        ...new Set(collections.map((c) => path.resolve(root, c.dir))),
    ];

    const watcher = chokidar.watch(dirs, {
        ignoreInitial: true,
        awaitWriteFinish: { stabilityThreshold: 80, pollInterval: 20 },
    });

    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastTrigger = "";

    function schedule(trigger: string) {
        lastTrigger = trigger;
        if (timer) clearTimeout(timer);
        timer = setTimeout(reindex, debounce);
    }

    async function reindex() {
        timer = null;
        const res = await index(api, { root, collections });
        opts.onReindex?.({
            trigger: lastTrigger,
            upserted: res.upserted,
            deleted: res.deleted,
            ms: Math.round(res.durationMs),
        });
    }

    watcher.on("add", (f) => schedule(`+ ${path.relative(root, f)}`));
    watcher.on("change", (f) => schedule(`~ ${path.relative(root, f)}`));
    watcher.on("unlink", (f) => schedule(`- ${path.relative(root, f)}`));

    return {
        async close() {
            if (timer) clearTimeout(timer);
            await watcher.close();
        },
    };
}
