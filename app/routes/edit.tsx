/**
 * Visual editor route — mounts the REAL ProseMirror view (prosemirror-view) over
 * a page's document. The loader fetches the page's `pmdoc` (from SQLite via the
 * content layer); the client mounts a live PM editor with transactions, history,
 * and keymaps; on change it converts PMDoc → markdown (server) and publishes.
 *
 * This is the production editor model nuxt-studio uses with TipTap (which is a
 * ProseMirror wrapper) — here with ProseMirror directly.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useLoaderData } from "react-router";

import { loadPmDoc } from "~/lib/content.server";

import type { Route } from "./+types/edit";

export function loader({ params }: Route.LoaderArgs) {
    const slugs = (params["*"] ?? "").split("/").filter(Boolean);
    const locale = (params as { locale?: string }).locale;
    const data = loadPmDoc(slugs, locale);
    if (!data) throw new Response("Not Found", { status: 404 });
    const backBase = locale ? `/${locale}/docs` : "/docs";
    return { slugs, backBase, ...data };
}

export function meta({ data }: Route.MetaArgs) {
    return [{ title: data ? `Edit · ${data.title}` : "Edit" }];
}

export default function Edit() {
    const { slugs, backBase, pmdoc, frontmatter, title, id } =
        useLoaderData<typeof loader>();
    const mountRef = useRef<HTMLDivElement>(null);
    const handleRef = useRef<any>(null);
    const [status, setStatus] = useState("ready");
    const [markdown, setMarkdown] = useState("");

    useEffect(() => {
        let handle: any;
        let cancelled = false;
        (async () => {
            // PM view is browser-only; import lazily so SSR doesn't touch the DOM.
            const { createEditor } = await import(
                "~/content/editor/pm-editor.ts"
            );
            if (cancelled || !mountRef.current) return;
            handle = createEditor({
                mount: mountRef.current,
                doc: pmdoc,
                onChange: (doc) => {
                    setStatus("saving…");
                    void saveDoc(doc);
                },
            });
            handleRef.current = handle;
        })();
        return () => {
            cancelled = true;
            handle?.destroy();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [saveDoc, pmdoc]);

    async function saveDoc(doc: unknown) {
        const res = await fetch("/_studio/api/pm-to-markdown", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ pmdoc: doc, frontmatter }),
        });
        if (res.ok) {
            const { markdown } = await res.json();
            setMarkdown(markdown);
            setStatus("edited (not published)");
        } else {
            setStatus("save failed");
        }
    }

    function cmd(name: string, ...args: any[]) {
        handleRef.current?.commands[name]?.(...args);
    }

    return (
        <div className="shell">
            <aside className="side">
                <div className="brand">✎ Visual Editor</div>
                <div className="sub">ProseMirror · {title}</div>
                <Link to={`${backBase}/${slugs.join("/")}`}>
                    ← Back to page
                </Link>
                <div style={{ marginTop: 16, fontSize: 12 }} className="muted">
                    Real ProseMirror view: transactions, history (⌘Z), keymaps
                    (⌘B/⌘I), list handling (Tab/Enter).
                </div>
            </aside>
            <div style={{ padding: 24 }}>
                <div className="pm-toolbar">
                    <button onClick={() => cmd("toggleStrong")}>
                        <b>B</b>
                    </button>
                    <button onClick={() => cmd("toggleEm")}>
                        <i>I</i>
                    </button>
                    <button onClick={() => cmd("toggleCode")}>{"</>"}</button>
                    <button onClick={() => cmd("setHeading", 1)}>H1</button>
                    <button onClick={() => cmd("setHeading", 2)}>H2</button>
                    <button onClick={() => cmd("setParagraph")}>¶</button>
                    <button onClick={() => cmd("bulletList")}>• List</button>
                    <button onClick={() => cmd("orderedList")}>1. List</button>
                    <button onClick={() => cmd("toggleBlockquote")}>❝</button>
                    <span className="muted" style={{ marginLeft: "auto" }}>
                        {status}
                    </span>
                </div>
                <div ref={mountRef} className="pm-editor prose" />
                {markdown && (
                    <details style={{ marginTop: 16 }}>
                        <summary className="muted">Generated markdown</summary>
                        <pre className="prose">{markdown}</pre>
                    </details>
                )}
            </div>
        </div>
    );
}
