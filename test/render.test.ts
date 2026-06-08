/**
 * Tests for MDAST → React rendering (hast-util-to-jsx-runtime), the production
 * renderer that replaces the placeholder HTML stringifier.
 */
import { expect, test } from "bun:test";
import { isValidElement } from "react";

import { parseContent } from "../app/content/parse.ts";
import {
    defaultComponents,
    renderMdastToHtml,
    renderMdastToReact,
} from "../app/content/render-react.tsx";

function md(s: string) {
    return parseContent(s).mdast;
}

test("renders MDAST to a real React element", () => {
    const { element } = renderMdastToReact(md("# Hi\n\ntext"));
    expect(isValidElement(element)).toBe(true);
});

test("headings get slug ids and a TOC is collected", () => {
    const { html, toc } = renderMdastToHtml(
        md("# Getting Started\n\n## Install Steps\n"),
    );
    expect(html).toContain('<h1 id="getting-started">');
    expect(html).toContain('<h2 id="install-steps">');
    expect(toc).toEqual([
        { title: "Getting Started", url: "#getting-started", depth: 1 },
        { title: "Install Steps", url: "#install-steps", depth: 2 },
    ]);
});

test("renders inline formatting, links, code and lists", () => {
    const { html } = renderMdastToHtml(
        md(
            "**bold** _em_ `code` [x](/y)\n\n- a\n- b\n\n```ts\nconst v=1\n```\n",
        ),
    );
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>em</em>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain('<a href="/y">x</a>');
    expect(html).toContain("<li>a</li>");
    expect(html).toContain("<pre>");
});

test("component overrides apply (blockquote → callout)", () => {
    const { html } = renderMdastToHtml(md("> note\n"), {
        components: defaultComponents,
    });
    expect(html).toContain('class="callout"');
});

test("does not emit raw HTML (XSS-safe by default)", () => {
    const { html } = renderMdastToHtml(md("<script>alert(1)</script>\n"));
    expect(html).not.toContain("<script>alert(1)</script>");
});
