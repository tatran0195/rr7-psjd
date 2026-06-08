/**
 * Content parsing — reuses **fumadocs-core's own parsers** directly:
 *   - `frontmatter()`  from `fumadocs-core/content/md/frontmatter`
 *   - `remarkHeading` + `remarkStructure` from `fumadocs-core/mdx-plugins`
 *     (the exact search/structure pipeline Fumadocs uses)
 *
 * We still keep the MDAST tree (canonical interchange) but DON'T compile to a
 * JS/JSX module — content stays out of the bundler's module graph (the OOM fix).
 */
import { frontmatter as fumaFrontmatter } from "fumadocs-core/content/md/frontmatter";
// import from specific subpaths (the barrel pulls in remark-image → node-only fileURLToPath)
import { remarkHeading } from "fumadocs-core/mdx-plugins/remark-heading";
import { remarkStructure } from "fumadocs-core/mdx-plugins/remark-structure";
import { dump as dumpYaml } from "js-yaml";
import type { Root } from "mdast";
import { toString as mdastToString } from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { VFile } from "vfile";

import type { StructuredData, TOCItem } from "./types.ts";

// MDAST parser used for the stored tree (no heading-id mutation here).
const mdProcessor = unified().use(remarkParse).use(remarkGfm);
// fumadocs' structure pipeline: heading ids → structured search data.
const structureProcessor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkHeading)
    .use(remarkStructure);
const mdStringifier = unified().use(remarkStringify, {
    bullet: "-",
    fences: true,
    rule: "-",
});

export interface ParsedFile {
    frontmatter: Record<string, unknown>;
    /** raw markdown body (frontmatter stripped) */
    content: string;
    /** MDAST tree (JSON-serializable) — canonical interchange format */
    mdast: Root;
    toc: TOCItem[];
    structured: StructuredData;
}

export function slugify(text: string): string {
    return text
        .toLowerCase()
        .trim()
        .replace(/[^\w\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-");
}

/** Parse markdown/MDX content into the SQLite-storable shape. */
export function parseContent(raw: string): ParsedFile {
    // fumadocs-core frontmatter parser (same as @fumadocs/local-md uses)
    const { data: frontmatter, content } = fumaFrontmatter(raw);
    const mdast = mdProcessor.parse(content) as Root;

    // TOC from the MDAST headings (depth ≤ 3), with fumadocs-style slug ids
    const toc: TOCItem[] = [];
    for (const node of mdast.children as any[]) {
        if (node.type === "heading" && node.depth <= 3) {
            const text = mdastToString(node);
            toc.push({
                title: text,
                url: `#${slugify(text)}`,
                depth: node.depth,
            });
        }
    }

    // structured search data via fumadocs-core's remarkStructure
    const file = new VFile(content);
    const tree = structureProcessor.parse(file);
    structureProcessor.runSync(tree, file);
    const sd = (file.data as { structuredData?: StructuredData })
        .structuredData ?? {
        headings: [],
        contents: [],
    };

    return { frontmatter, content, mdast, toc, structured: sd };
}

/**
 * Split a page into searchable sections by heading — mirrors nuxt/content's
 * `splitPageIntoSections` (src/runtime/internal/search.ts). Each section carries
 * a heading-anchored id, its title, the breadcrumb `titles[]`, accumulated
 * `content`, and the heading `level`. Powers section-level weighted FTS search.
 */
export interface SearchSection {
    /** path#anchor (anchor empty for the page-level section) */
    id: string;
    title: string;
    /** breadcrumb of ancestor headings */
    titles: string[];
    content: string;
    level: number;
}

export function splitIntoSections(
    mdast: Root,
    page: { path: string; title: string; description?: string },
    opts: { minLevel?: number; maxLevel?: number } = {},
): SearchSection[] {
    const minLevel = opts.minLevel ?? 1;
    const maxLevel = opts.maxLevel ?? 6;

    // page-level section (title + description), like nuxt/content
    const sections: SearchSection[] = [
        {
            id: page.path,
            title: page.title || "",
            titles: [],
            content: (page.description || "").trim(),
            level: 1,
        },
    ];

    let section = 1;
    let previousHeadingLevel = 0;
    const titles: string[] = [page.title || ""];
    const norm = (s: string) => s.trim().toLowerCase();

    for (const node of (mdast.children ?? []) as any[]) {
        if (node.type === "heading") {
            const level = node.depth as number;
            if (level < minLevel || level > maxLevel) continue;
            const title = mdastToString(node).trim();
            const id = slugify(title);

            // Fold the leading h1 into the page-level root section when its text equals
            // the page title (avoids a duplicate "Introduction / Introduction" result),
            // mirroring nuxt/content. The root keeps its id (= page.path) but adopts
            // the h1's anchor so links jump to the heading.
            if (
                level === 1 &&
                section === 1 &&
                page.title &&
                norm(title) === norm(page.title)
            ) {
                sections[0]!.id = `${page.path}#${id}`;
                titles.splice(0, titles.length);
                titles.push(title);
                previousHeadingLevel = level;
                continue;
            }

            if (level === 1) {
                titles.splice(0, titles.length);
            } else if (level < previousHeadingLevel) {
                titles.splice(level - 1, titles.length - 1);
            } else if (level === previousHeadingLevel) {
                titles.pop();
            }

            sections.push({
                id: `${page.path}#${id}`,
                title,
                titles: [...titles],
                content: "",
                level,
            });
            titles.push(title);
            previousHeadingLevel = level;
            section += 1;
        } else {
            // For lists, join each item with a space so adjacent items don't merge
            // into one token (e.g. "memory" + "mtime" → "memorymtime").
            const content =
                node.type === "list"
                    ? (node.children ?? [])
                          .map((li: any) => mdastToString(li).trim())
                          .filter(Boolean)
                          .join(" ")
                    : mdastToString(node).trim();
            if (!content) continue;
            if (section === 1 && sections[section - 1]?.content === content)
                continue;
            sections[section - 1]!.content =
                `${sections[section - 1]!.content} ${content}`.trim();
        }
    }

    return sections;
}

/** Render a stored MDAST tree back to raw markdown (used by Studio publish). */
export function mdastToMarkdown(
    mdast: Root,
    frontmatter?: Record<string, unknown>,
): string {
    const body = mdStringifier.stringify(mdast as never);
    if (frontmatter && Object.keys(frontmatter).length > 0) {
        // YAML frontmatter block (js-yaml is what fumadocs uses for frontmatter)
        const yaml = dumpYaml(frontmatter, { lineWidth: -1 }).trimEnd();
        return `---\n${yaml}\n---\n\n${body}`;
    }
    return body;
}

/**
 * @deprecated Superseded by `renderMdastToReact`/`renderMdastToHtml` in
 * `src/render-react.tsx`, which renders via `hast-util-to-jsx-runtime` (the same
 * library fumadocs-core uses) and supports custom components. Kept only as a
 * zero-dependency fallback reference.
 */
export function mdastToHtml(mdast: Root): { html: string; toc: TOCItem[] } {
    const toc: TOCItem[] = [];
    const out: string[] = [];

    function inline(node: any): string {
        if (node.type === "text") return escapeHtml(node.value);
        if (node.type === "inlineCode")
            return `<code>${escapeHtml(node.value)}</code>`;
        if (node.type === "strong")
            return `<strong>${childrenInline(node)}</strong>`;
        if (node.type === "emphasis") return `<em>${childrenInline(node)}</em>`;
        if (node.type === "link")
            return `<a href="${escapeHtml(node.url)}">${childrenInline(node)}</a>`;
        if (node.children) return childrenInline(node);
        if ("value" in node) return escapeHtml(node.value);
        return "";
    }
    function childrenInline(node: any): string {
        return (node.children ?? []).map(inline).join("");
    }

    for (const node of (mdast as any).children ?? []) {
        switch (node.type) {
            case "heading": {
                const text = mdastToString(node);
                const id = slugify(text);
                if (node.depth <= 3)
                    toc.push({ title: text, url: `#${id}`, depth: node.depth });
                out.push(
                    `<h${node.depth} id="${id}">${childrenInline(node)}</h${node.depth}>`,
                );
                break;
            }
            case "paragraph":
                out.push(`<p>${childrenInline(node)}</p>`);
                break;
            case "code":
                out.push(
                    `<pre><code class="language-${escapeHtml(node.lang ?? "")}">${escapeHtml(node.value)}</code></pre>`,
                );
                break;
            case "list": {
                const tag = node.ordered ? "ol" : "ul";
                const items = (node.children ?? [])
                    .map(
                        (li: any) =>
                            `<li>${(li.children ?? []).map(blockOrInline).join("")}</li>`,
                    )
                    .join("");
                out.push(`<${tag}>${items}</${tag}>`);
                break;
            }
            case "blockquote":
                out.push(
                    `<blockquote>${(node.children ?? []).map(blockOrInline).join("")}</blockquote>`,
                );
                break;
            case "thematicBreak":
                out.push("<hr />");
                break;
            default:
                out.push(`<p>${childrenInline(node)}</p>`);
        }
    }

    function blockOrInline(node: any): string {
        if (node.type === "paragraph") return childrenInline(node);
        return inline(node);
    }

    return { html: out.join("\n"), toc };
}

function escapeHtml(s: string): string {
    return String(s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}
