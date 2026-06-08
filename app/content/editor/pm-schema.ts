/**
 * Real ProseMirror Schema (the `prosemirror-model` one), mapping our node/mark
 * vocabulary to a live PM schema so the editor can use the genuine
 * prosemirror-view with transactions, history, and keymaps.
 *
 * Our portable JSON model (`PMDoc` in ./prosemirror-schema.ts) maps 1:1 to this
 * schema's document JSON, so MDAST⇄PMDoc converters keep working and the editor
 * gains a real transaction system.
 */
import { type Node as PMNode, Schema } from "prosemirror-model";

import type { PMDoc } from "./prosemirror-schema.ts";

/** PM schema covering our blocks + marks (headings, lists, code, blockquote…). */
export const pmSchema = new Schema({
    nodes: {
        doc: { content: "block+" },
        paragraph: {
            group: "block",
            content: "inline*",
            parseDOM: [{ tag: "p" }],
            toDOM: () => ["p", 0],
        },
        heading: {
            group: "block",
            content: "inline*",
            attrs: { level: { default: 1 } },
            defining: true,
            parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
                tag: `h${level}`,
                attrs: { level },
            })),
            toDOM: (n) => [`h${n.attrs.level}`, 0],
        },
        blockquote: {
            group: "block",
            content: "block+",
            parseDOM: [{ tag: "blockquote" }],
            toDOM: () => ["blockquote", 0],
        },
        code_block: {
            group: "block",
            content: "text*",
            marks: "",
            code: true,
            attrs: { lang: { default: "" } },
            defining: true,
            parseDOM: [{ tag: "pre", preserveWhitespace: "full" }],
            toDOM: () => ["pre", ["code", 0]],
        },
        bullet_list: {
            group: "block",
            content: "list_item+",
            parseDOM: [{ tag: "ul" }],
            toDOM: () => ["ul", 0],
        },
        ordered_list: {
            group: "block",
            content: "list_item+",
            parseDOM: [{ tag: "ol" }],
            toDOM: () => ["ol", 0],
        },
        list_item: {
            content: "block+",
            parseDOM: [{ tag: "li" }],
            toDOM: () => ["li", 0],
            defining: true,
        },
        horizontal_rule: {
            group: "block",
            parseDOM: [{ tag: "hr" }],
            toDOM: () => ["hr"],
        },
        text: { group: "inline" },
    },
    marks: {
        strong: {
            parseDOM: [{ tag: "strong" }, { tag: "b" }],
            toDOM: () => ["strong", 0],
        },
        em: {
            parseDOM: [{ tag: "em" }, { tag: "i" }],
            toDOM: () => ["em", 0],
        },
        code: {
            parseDOM: [{ tag: "code" }],
            toDOM: () => ["code", 0],
        },
        link: {
            attrs: { href: { default: "" } },
            inclusive: false,
            parseDOM: [
                {
                    tag: "a[href]",
                    getAttrs: (el: HTMLElement) => ({ href: el.getAttribute("href") }),
                },
            ],
            toDOM: (m) => ["a", { href: m.attrs.href }, 0],
        },
    },
});

/** Our PMDoc JSON → a real PM Node (validated against pmSchema). */
export function pmDocToNode(doc: PMDoc): PMNode {
    return pmSchema.nodeFromJSON(normalizeForPM(doc));
}

/** A real PM Node → our portable PMDoc JSON. */
export function nodeToPMDoc(node: PMNode): PMDoc {
    return node.toJSON() as PMDoc;
}

/**
 * PM requires text nodes to be non-empty and code_block content to be plain
 * text. Normalize our JSON so nodeFromJSON never throws on edge cases.
 */
function normalizeForPM(doc: PMDoc): any {
    function fixInline(content: any[] | undefined): any[] {
        return (content ?? []).filter(
            (n) => !(n.type === "text" && (!n.text || n.text.length === 0)),
        );
    }
    function fixBlock(node: any): any {
        if (node.type === "text") return node;
        const out: any = { type: node.type };
        if (node.attrs) out.attrs = node.attrs;
        if (node.content) {
            out.content =
                node.type === "paragraph" || node.type === "heading"
                    ? fixInline(node.content)
                    : node.content.map(fixBlock);
            // PM disallows empty paragraph content array? empty is fine; keep as-is.
        }
        return out;
    }
    return { type: "doc", content: (doc.content ?? []).map(fixBlock) };
}
