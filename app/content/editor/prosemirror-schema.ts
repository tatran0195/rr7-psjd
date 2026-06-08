/**
 * A ProseMirror/TipTap-style document model + schema.
 *
 * This is the data layer a real ProseMirror/TipTap editor uses: a strongly typed
 * document tree (doc → block nodes → inline nodes, with marks), independent of
 * the DOM. nuxt-studio uses TipTap over a similar tree; here we define the schema
 * explicitly and convert MDAST ⇄ PMDoc so the visual editor edits a real model
 * (not scraped HTML) and round-trips losslessly to markdown.
 */

export type MarkType = "strong" | "em" | "code" | "link";

export interface Mark {
    type: MarkType;
    attrs?: { href?: string };
}

export interface PMText {
    type: "text";
    text: string;
    marks?: Mark[];
}

export type PMInline = PMText;

export interface PMNode {
    type: string; // 'paragraph' | 'heading' | 'bullet_list' | 'list_item' | 'blockquote' | 'code_block' | 'horizontal_rule'
    attrs?: Record<string, unknown>;
    content?: (PMNode | PMInline)[];
}

export interface PMDoc {
    type: "doc";
    content: PMNode[];
}

/**
 * Schema spec: which nodes/marks exist and their constraints. Used to validate
 * documents and to drive the editor's toolbar (like a ProseMirror Schema).
 */
export interface NodeSpec {
    group: "block" | "inline";
    /** content this node may contain: 'inline' | 'block' | 'list_item' | 'text' | 'none' */
    content: "inline" | "block" | "list_item" | "text" | "none";
    attrs?: string[];
}

export const schema: { nodes: Record<string, NodeSpec>; marks: MarkType[] } = {
    nodes: {
        doc: { group: "block", content: "block" },
        paragraph: { group: "block", content: "inline" },
        heading: { group: "block", content: "inline", attrs: ["level"] },
        blockquote: { group: "block", content: "block" },
        bullet_list: { group: "block", content: "list_item" },
        ordered_list: { group: "block", content: "list_item" },
        list_item: { group: "block", content: "block" },
        code_block: { group: "block", content: "text", attrs: ["lang"] },
        horizontal_rule: { group: "block", content: "none" },
        text: { group: "inline", content: "none" },
    },
    marks: ["strong", "em", "code", "link"],
};

/** Validate a PMDoc against the schema (structural sanity check). */
export function validateDoc(doc: PMDoc): string[] {
    const errors: string[] = [];
    if (doc.type !== "doc") errors.push('root must be type "doc"');
    function walk(node: PMNode | PMInline, _parentType: string) {
        if ("text" in node) {
            for (const m of node.marks ?? []) {
                if (!schema.marks.includes(m.type))
                    errors.push(`unknown mark "${m.type}"`);
            }
            return;
        }
        const spec = schema.nodes[node.type];
        if (!spec) {
            errors.push(`unknown node "${node.type}"`);
            return;
        }
        for (const child of node.content ?? []) walk(child, node.type);
    }
    for (const n of doc.content ?? []) walk(n, "doc");
    return errors;
}

// ---- helpers for building docs (used by converters/tests) ----
export const t = (text: string, marks?: Mark[]): PMText => ({
    type: "text",
    text,
    ...(marks && { marks }),
});
export const node = (
    type: string,
    content?: (PMNode | PMInline)[],
    attrs?: Record<string, unknown>,
): PMNode => ({
    type,
    ...(attrs && { attrs }),
    ...(content && { content }),
});
