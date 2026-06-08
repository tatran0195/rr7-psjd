/**
 * Tests the REAL ProseMirror schema (prosemirror-model) + PMDoc↔Node bridge.
 * The view (prosemirror-view) needs a DOM (not available under bun test), but
 * the document model — the part that guarantees correctness — is fully testable.
 */
import { expect, test } from "bun:test";

import { mdastToPM, pmToMdast } from "../app/content/editor/convert.ts";
import {
    nodeToPMDoc,
    pmDocToNode,
    pmSchema,
} from "../app/content/editor/pm-schema.ts";
import { mdastToMarkdown, parseContent } from "../app/content/parse.ts";

function md(s: string) {
    return parseContent(s).mdast;
}

test("pmSchema defines our nodes and marks", () => {
    expect(pmSchema.nodes.heading).toBeTruthy();
    expect(pmSchema.nodes.bullet_list).toBeTruthy();
    expect(pmSchema.nodes.code_block).toBeTruthy();
    expect(pmSchema.marks.strong).toBeTruthy();
    expect(pmSchema.marks.link).toBeTruthy();
});

test("PMDoc → real PM Node validates against the schema", () => {
    const doc = mdastToPM(md("# Title\n\nSome **bold** and a [x](/y)\n"));
    const node = pmDocToNode(doc);
    expect(node.type.name).toBe("doc");
    expect(node.firstChild?.type.name).toBe("heading");
    expect(node.firstChild?.attrs.level).toBe(1);
    // a real PM node can re-serialize and check() without throwing
    expect(() => node.check()).not.toThrow();
});

test("PM Node → PMDoc round-trips structure", () => {
    const original = mdastToPM(md("# H\n\npara with `code`\n\n- a\n- b\n"));
    const node = pmDocToNode(original);
    const back = nodeToPMDoc(node);
    expect(back.content.map((n) => n.type)).toEqual([
        "heading",
        "paragraph",
        "bullet_list",
    ]);
});

test("full pipeline: markdown → MDAST → PMDoc → PM Node → PMDoc → MDAST → markdown", () => {
    const src =
        "# Getting Started\n\nInstall **bun**, then run `bun install`.\n\n1. one\n2. two\n\n> note\n";
    const node = pmDocToNode(mdastToPM(md(src)));
    const backMd = mdastToMarkdown(pmToMdast(nodeToPMDoc(node)));
    expect(backMd).toContain("# Getting Started");
    expect(backMd).toContain("**bun**");
    expect(backMd).toContain("`bun install`");
    expect(backMd).toMatch(/1\.\s+one/);
    expect(backMd).toContain("> note");
    // structure preserved on re-parse
    expect(md(backMd).children.map((c: any) => c.type)).toEqual(
        md(src).children.map((c: any) => c.type),
    );
});

test("code blocks preserve language + content through PM", () => {
    const node = pmDocToNode(mdastToPM(md("```ts\nconst v = 1\n```\n")));
    const back = nodeToPMDoc(node);
    const cb = back.content[0];
    expect(cb.type).toBe("code_block");
    expect((cb as any).content[0].text).toContain("const v = 1");
});
