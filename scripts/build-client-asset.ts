#!/usr/bin/env bun
/**
 * Regenerate src/studio-ui/client.generated.ts from assets/client.js.
 * Run after editing the Studio client asset.
 */
import { readFileSync, writeFileSync } from "node:fs";

// Concatenate icons.js (icon helpers) + client.js (the app) into one bundle.
const icons = readFileSync(
    new URL("../app/content/studio-ui/assets/icons.js", import.meta.url),
    "utf8",
);
const client = readFileSync(
    new URL("../app/content/studio-ui/assets/client.js", import.meta.url),
    "utf8",
);
const js = `${icons}\n${client}`;
const b64 = Buffer.from(js, "utf8").toString("base64");
const out =
    "// AUTO-GENERATED from assets/client.js — do not edit by hand.\n" +
    "// Regenerate: bun run scripts/build-client-asset.ts\n" +
    `export const STUDIO_CLIENT_JS_B64 = ${JSON.stringify(b64)};\n`;
writeFileSync(
    new URL("../app/content/studio-ui/client.generated.ts", import.meta.url),
    out,
);
console.log(`wrote client.generated.ts (${b64.length} b64 chars)`);
