/**
 * Tests for the visual editor's HTML→Markdown serializer (DOM-agnostic core).
 * Verifies the visual ⇄ markdown round-trip the editor relies on.
 */
import { expect, test } from "bun:test";

import { parseContent } from "../app/content/parse.ts";
import {
    el,
    serializeBlocks,
    text,
} from "../app/content/studio-ui/html-to-markdown.ts";

test("serializes headings, paragraphs, emphasis, links", () => {
    const dom = el("root", [
        el("h1", [text("Title")]),
        el("p", [
            text("Some "),
            el("strong", [text("bold")]),
            text(" and "),
            el("em", [text("em")]),
        ]),
        el("p", [el("a", [text("link")], { href: "/x" })]),
    ]);
    const md = serializeBlocks(dom);
    expect(md).toContain("# Title");
    expect(md).toContain("Some **bold** and _em_");
    expect(md).toContain("[link](/x)");
});

test("serializes lists, blockquotes, code blocks", () => {
    const dom = el("root", [
        el("ul", [el("li", [text("a")]), el("li", [text("b")])]),
        el("blockquote", [text("note")]),
        el("pre", [], { text: "const v = 1" }),
    ]);
    const md = serializeBlocks(dom);
    expect(md).toContain("- a\n\n- b"); // blocks joined by blank lines
    expect(md).toContain("> note");
    expect(md).toContain("```\nconst v = 1\n```");
});

test("visual → markdown → MDAST is stable (round-trip)", () => {
    const dom = el("root", [
        el("h1", [text("Getting Started")]),
        el("p", [text("Install "), el("code", [text("bun")], { text: "bun" })]),
    ]);
    const md = serializeBlocks(dom);
    // re-parsing the produced markdown yields the expected structure
    const { mdast } = parseContent(md);
    const types = mdast.children.map((c: any) => c.type);
    expect(types).toEqual(["heading", "paragraph"]);
    expect((mdast.children[0] as any).depth).toBe(1);
});
