/**
 * Tests for the ProseMirror-style editor model + MDAST⇄PMDoc converters.
 */
import { expect, test } from "bun:test";

import { mdastToPM, pmToMdast } from "../app/content/editor/convert.ts";
import {
    schema,
    validateDoc,
} from "../app/content/editor/prosemirror-schema.ts";
import { mdastToMarkdown, parseContent } from "../app/content/parse.ts";

function md(s: string) {
    return parseContent(s).mdast;
}

test("schema exposes nodes and marks (TipTap-like)", () => {
    expect(Object.keys(schema.nodes)).toContain("heading");
    expect(Object.keys(schema.nodes)).toContain("bullet_list");
    expect(schema.marks).toEqual(["strong", "em", "code", "link"]);
});

test("MDAST → PMDoc produces a valid typed document", () => {
    const doc = mdastToPM(
        md("# Title\n\nSome **bold** and `code` and [x](/y)\n"),
    );
    expect(doc.type).toBe("doc");
    expect(validateDoc(doc)).toEqual([]);
    expect(doc.content[0].type).toBe("heading");
    expect(doc.content[0].attrs?.level).toBe(1);
    // marks captured
    const para = doc.content[1];
    const hasStrong = JSON.stringify(para).includes('"strong"');
    const hasLink = JSON.stringify(para).includes('"link"');
    expect(hasStrong && hasLink).toBe(true);
});

test("PMDoc → MDAST → markdown round-trips structure", () => {
    const original =
        "# Getting Started\n\nInstall **bun** then run `bun install`.\n\n- a\n- b\n\n> note\n";
    const doc = mdastToPM(md(original));
    const back = mdastToMarkdown(pmToMdast(doc));
    // re-parse both and compare normalized structure
    const t1 = md(original).children.map((c: any) => c.type);
    const t2 = md(back).children.map((c: any) => c.type);
    expect(t2).toEqual(t1);
    expect(back).toContain("# Getting Started");
    expect(back).toContain("**bun**");
    expect(back).toContain("`bun install`");
    expect(back).toContain("> note");
});

test("lists and code blocks round-trip", () => {
    const doc = mdastToPM(md("1. one\n2. two\n\n```ts\nconst v=1\n```\n"));
    expect(validateDoc(doc)).toEqual([]);
    const back = mdastToMarkdown(pmToMdast(doc));
    expect(back).toMatch(/1\.\s+one/);
    expect(back).toContain("```ts");
    expect(back).toContain("const v=1");
});

test("validateDoc flags unknown nodes/marks", () => {
    const bad = {
        type: "doc",
        content: [{ type: "mystery", content: [] }],
    } as any;
    expect(validateDoc(bad)).toContain('unknown node "mystery"');
});
