/**
 * MDAST ⇄ ProseMirror-doc converters.
 *
 * The visual editor edits a ProseMirror document; the canonical store is MDAST
 * (which round-trips to markdown for git). These converters are the bridge —
 * the same role nuxt-studio's comark ⇄ TipTap conversion plays.
 */
import type { Root as MdastRoot } from "mdast";

import type {
    Mark,
    PMDoc,
    PMInline,
    PMNode,
    PMText,
} from "./prosemirror-schema.ts";

// ---------- MDAST → PMDoc ----------

function inlineFromMdast(nodes: any[], marks: Mark[] = []): PMInline[] {
    const out: PMInline[] = [];
    for (const n of nodes ?? []) {
        switch (n.type) {
            case "text":
                out.push({
                    type: "text",
                    text: n.value,
                    ...(marks.length && { marks: [...marks] }),
                });
                break;
            case "strong":
                out.push(
                    ...inlineFromMdast(
                        n.children,
                        addMark(marks, { type: "strong" }),
                    ),
                );
                break;
            case "emphasis":
                out.push(
                    ...inlineFromMdast(
                        n.children,
                        addMark(marks, { type: "em" }),
                    ),
                );
                break;
            case "inlineCode":
                out.push({
                    type: "text",
                    text: n.value,
                    marks: addMark(marks, { type: "code" }),
                });
                break;
            case "link":
                out.push(
                    ...inlineFromMdast(
                        n.children,
                        addMark(marks, {
                            type: "link",
                            attrs: { href: n.url },
                        }),
                    ),
                );
                break;
            case "break":
                out.push({
                    type: "text",
                    text: "\n",
                    ...(marks.length && { marks: [...marks] }),
                });
                break;
            default:
                if (n.children) out.push(...inlineFromMdast(n.children, marks));
                else if (typeof n.value === "string")
                    out.push({ type: "text", text: n.value });
        }
    }
    return out;
}

function addMark(marks: Mark[], m: Mark): Mark[] {
    if (marks.some((x) => x.type === m.type)) return marks;
    return [...marks, m];
}

function blockFromMdast(n: any): PMNode | null {
    switch (n.type) {
        case "paragraph":
            return { type: "paragraph", content: inlineFromMdast(n.children) };
        case "heading":
            return {
                type: "heading",
                attrs: { level: n.depth },
                content: inlineFromMdast(n.children),
            };
        case "blockquote":
            return {
                type: "blockquote",
                content: n.children.map(blockFromMdast).filter(Boolean),
            };
        case "list":
            return {
                type: n.ordered ? "ordered_list" : "bullet_list",
                content: n.children.map((li: any) => ({
                    type: "list_item",
                    content: li.children.map(blockFromMdast).filter(Boolean),
                })),
            };
        case "code":
            return {
                type: "code_block",
                attrs: { lang: n.lang ?? "" },
                content: [{ type: "text", text: n.value }],
            };
        case "thematicBreak":
            return { type: "horizontal_rule" };
        default:
            if (n.children)
                return {
                    type: "paragraph",
                    content: inlineFromMdast(n.children),
                };
            return null;
    }
}

export function mdastToPM(mdast: MdastRoot): PMDoc {
    return {
        type: "doc",
        content: (mdast.children ?? [])
            .map(blockFromMdast)
            .filter(Boolean) as PMNode[],
    };
}

// ---------- PMDoc → MDAST ----------

function inlineToMdast(nodes: PMInline[]): any[] {
    return nodes.map((n) => {
        const text = (n as PMText).text;
        let node: any = { type: "text", value: text };
        for (const m of n.marks ?? []) {
            if (m.type === "code") node = { type: "inlineCode", value: text };
            else if (m.type === "strong")
                node = { type: "strong", children: [node] };
            else if (m.type === "em")
                node = { type: "emphasis", children: [node] };
            else if (m.type === "link")
                node = {
                    type: "link",
                    url: m.attrs?.href ?? "",
                    children: [node],
                };
        }
        return node;
    });
}

function blockToMdast(n: PMNode): any {
    switch (n.type) {
        case "paragraph":
            return {
                type: "paragraph",
                children: inlineToMdast((n.content ?? []) as PMInline[]),
            };
        case "heading":
            return {
                type: "heading",
                depth: (n.attrs?.level as number) ?? 1,
                children: inlineToMdast((n.content ?? []) as PMInline[]),
            };
        case "blockquote":
            return {
                type: "blockquote",
                children: (n.content ?? []).map((c) =>
                    blockToMdast(c as PMNode),
                ),
            };
        case "bullet_list":
        case "ordered_list":
            return {
                type: "list",
                ordered: n.type === "ordered_list",
                children: (n.content ?? []).map((li) => ({
                    type: "listItem",
                    children: ((li as PMNode).content ?? []).map((c) =>
                        blockToMdast(c as PMNode),
                    ),
                })),
            };
        case "code_block":
            return {
                type: "code",
                lang: (n.attrs?.lang as string) || null,
                value: (n.content?.[0] as PMText)?.text ?? "",
            };
        case "horizontal_rule":
            return { type: "thematicBreak" };
        default:
            return {
                type: "paragraph",
                children: inlineToMdast((n.content ?? []) as PMInline[]),
            };
    }
}

export function pmToMdast(doc: PMDoc): MdastRoot {
    return {
        type: "root",
        children: doc.content.map(blockToMdast),
    } as MdastRoot;
}
