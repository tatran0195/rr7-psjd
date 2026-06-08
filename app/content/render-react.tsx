/**
 * MDX/MDAST → React rendering.
 *
 * This is the production-shaped renderer the analysis called for: instead of the
 * placeholder `mdastToHtml`, we convert the stored MDAST tree → HAST → React
 * elements using `hast-util-to-jsx-runtime` — the SAME library fumadocs-core
 * uses (`hast-util-to-jsx-runtime`) to render MDX content.
 *
 * Flow (all lazy, at runtime — never bundled per page):
 *   stored MDAST (JSON)  →  mdast-util-to-hast  →  hast-util-to-jsx-runtime  →  React
 *
 * A component map lets custom elements (callouts, etc.) and standard tags be
 * overridden, exactly like passing `components` to Fumadocs' MDX renderer.
 * Rendered output is cached as static HTML in the `compiled` column.
 */

import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import type { Root as MdastRoot } from "mdast";
import { toHast } from "mdast-util-to-hast";
import {
    type ComponentType,
    createElement,
    type JSX,
    type ReactNode,
} from "react";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { visit } from "unist-util-visit";

import { slugify } from "./parse.ts";
import type { TOCItem } from "./types.ts";

export type Components = Record<
    string,
    ComponentType<any> | keyof JSX.IntrinsicElements
>;

export interface RenderReactOptions {
    /** override/add components (e.g. { Callout, h1: MyH1 }) */
    components?: Components;
}

export interface RenderReactResult {
    element: ReactNode;
    toc: TOCItem[];
}

/** Add `id` to headings (rehype-slug-style) and collect a TOC. */
function addHeadingIds(hast: any): TOCItem[] {
    const toc: TOCItem[] = [];
    visit(hast, "element", (node: any) => {
        const m = /^h([1-6])$/.exec(node.tagName);
        if (!m) return;
        const text = collectText(node);
        const id = slugify(text);
        node.properties = node.properties || {};
        if (!node.properties.id) node.properties.id = id;
        const depth = Number(m[1]);
        if (depth <= 3) toc.push({ title: text, url: `#${id}`, depth });
    });
    return toc;
}

function collectText(node: any): string {
    if (node.type === "text") return node.value;
    if (node.children) return node.children.map(collectText).join("");
    return "";
}

/** Render stored MDAST to a React element tree (+ TOC). */
export function renderMdastToReact(
    mdast: MdastRoot,
    options: RenderReactOptions = {},
): RenderReactResult {
    const hast = toHast(mdast, { allowDangerousHtml: false }) as any;
    const toc = addHeadingIds(hast);

    const element = toJsxRuntime(hast, {
        Fragment,
        jsx,
        jsxs,
        components: options.components as never,
        // unknown MDX components (mdxJsxFlowElement) degrade to their children
        passKeys: true,
        elementAttributeNameCase: "react",
    });

    return { element, toc };
}

/** Render to a static HTML string (used for the `compiled` cache + previews). */
export function renderMdastToHtml(
    mdast: MdastRoot,
    options: RenderReactOptions = {},
): { html: string; toc: TOCItem[] } {
    const { element, toc } = renderMdastToReact(mdast, options);
    const html = renderToStaticMarkup(element as any);
    return { html, toc };
}

/** A small default component set demonstrating component overrides. */
export const defaultComponents: Components = {
    // Example: render blockquotes as styled callouts (like Fumadocs <Callout/>)
    blockquote: (props: any) =>
        createElement("blockquote", { className: "callout", ...props }),
};
