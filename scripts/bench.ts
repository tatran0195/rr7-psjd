#!/usr/bin/env bun

import { collections, ROOT } from "../app/content/config.ts";
/**
 * Memory + time benchmark for the indexer.
 *
 * Demonstrates the OOM thesis: peak heap stays ~flat as content grows because
 * the indexer is chunked and never holds all compiled output at once — unlike
 * the bundler-codegen approach that inlines every page into one module graph.
 *
 *   bun run scripts/bench.ts
 */
import { createDbApi, openDb } from "../app/content/db.ts";
import { index } from "../app/content/indexer.ts";

function mb(bytes: number) {
    return (bytes / 1024 / 1024).toFixed(1);
}

const DB = "bench.db";
await Bun.file(DB)
    .exists()
    .then((e) => e && Bun.$`rm -f ${DB} ${DB}-wal ${DB}-shm`.quiet());

const api = createDbApi(openDb(DB));

const before = process.memoryUsage();
let peakRss = before.rss;
const sampler = setInterval(() => {
    const m = process.memoryUsage();
    if (m.rss > peakRss) peakRss = m.rss;
}, 10);

const res = await index(api, { root: ROOT, collections, force: true });
clearInterval(sampler);

const after = process.memoryUsage();
api.close();

console.log("--- indexer benchmark ---");
console.log(`pages scanned : ${res.scanned}`);
console.log(`upserted      : ${res.upserted}`);
console.log(`time          : ${res.durationMs.toFixed(0)} ms`);
console.log(`heapUsed Δ    : ${mb(after.heapUsed - before.heapUsed)} MB`);
console.log(`heapUsed end  : ${mb(after.heapUsed)} MB`);
console.log(`peak RSS      : ${mb(peakRss)} MB`);
console.log(`db size       : ${mb(Bun.file(DB).size)} MB`);
