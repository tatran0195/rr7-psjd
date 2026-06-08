/**
 * HTML → Markdown serializer (DOM-agnostic core).
 *
 * The visual editor (contenteditable) produces an HTML DOM; on every edit we
 * serialize it back to markdown and store it as a draft. This is the round-trip
 * nuxt-studio performs through its tree (visual ⇄ markdown). The browser asset
 * (`assets/client.js`) contains a DOM-bound copy of this logic; this module is
 * the testable, framework-free version operating on a minimal node shape.
 */

export interface MiniNode {
    /** 'text' for text nodes, else lowercase tag name */
    type: string;
    value?: string; // for text
    href?: string; // for links
    children?: MiniNode[];
    /** raw text content (for code/pre) */
    text?: string;
}

export function text(value: string): MiniNode {
    return { type: "text", value };
}
export function el(
    type: string,
    children: MiniNode[] = [],
    extra: Partial<MiniNode> = {},
): MiniNode {
    return { type, children, ...extra };
}

function serializeInline(node: MiniNode): string {
    if (node.type === "text") return node.value ?? "";
    const kids = (node.children ?? []).map(serializeInline).join("");
    switch (node.type) {
        case "strong":
        case "b":
            return `**${kids}**`;
        case "em":
        case "i":
            return `_${kids}_`;
        case "code":
            return `\`${node.text ?? kids}\``;
        case "a":
            return `[${kids}](${node.href ?? ""})`;
        case "br":
            return "\n";
        default:
            return kids;
    }
}

export function serializeBlocks(root: MiniNode): string {
    const out: string[] = [];
    for (const n of root.children ?? []) {
        if (n.type === "text") {
            const t = (n.value ?? "").trim();
            if (t) out.push(t);
            continue;
        }
        const m = /^h([1-6])$/.exec(n.type);
        if (m) {
            out.push(`${"#".repeat(Number(m[1]))} ${serializeInline(n)}`);
        } else if (n.type === "p") {
            out.push(serializeInline(n));
        } else if (n.type === "blockquote") {
            out.push(`> ${serializeInline(n).replace(/\n/g, "\n> ")}`);
        } else if (n.type === "ul") {
            for (const li of n.children ?? [])
                out.push(`- ${serializeInline(li)}`);
        } else if (n.type === "ol") {
            let i = 1;
            for (const li of n.children ?? [])
                out.push(`${i++}. ${serializeInline(li)}`);
        } else if (n.type === "pre") {
            out.push(`\`\`\`\n${n.text ?? ""}\n\`\`\``);
        } else if (n.type === "hr") {
            out.push("---");
        } else {
            const t = serializeInline(n).trim();
            if (t) out.push(t);
        }
    }
    return `${out.join("\n\n")}\n`;
}
