#!/usr/bin/env bun
/**
 * Generate N synthetic markdown pages to stress-test the indexer.
 *   bun run scripts/gen-fixtures.ts 2000
 * Writes to content/docs/bench/.
 */
import fs from "node:fs/promises";
import path from "node:path";

const N = Number(process.argv[2] ?? 1000);
const dir = path.resolve("content/docs/bench");
await fs.rm(dir, { recursive: true, force: true });
await fs.mkdir(dir, { recursive: true });

const lorem = (n: number) =>
    Array.from(
        { length: n },
        (_, i) =>
            `Paragraph ${i} with some **bold** and \`code\` and a [link](/x). `,
    ).join("");

let bytes = 0;
for (let i = 0; i < N; i++) {
    const body = `---
title: Page ${i}
description: Synthetic benchmark page number ${i}.
tags: [bench, generated]
---

# Page ${i}

${lorem(8)}

## Section A

${lorem(6)}

\`\`\`ts
export const value${i} = ${i};
\`\`\`

## Section B

${lorem(6)}

- item one
- item two
- item three
`;
    const file = path.join(dir, `page-${String(i).padStart(5, "0")}.md`);
    await fs.writeFile(file, body);
    bytes += body.length;
}
console.log(
    `generated ${N} pages (${(bytes / 1024 / 1024).toFixed(2)} MB) in ${dir}`,
);
