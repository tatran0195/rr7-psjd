import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import type { ClientSearchResult } from "~/content/client-db/client.ts";
import { getClientDB } from "~/lib/client-db";

/**
 * Progressive-enhancement instant search powered by the browser WASM SQLite
 * tier. If sql.js + the dump load, search runs entirely client-side (no server
 * round-trip). Otherwise it falls back to the server `/search` route via the
 * surrounding <Form>.
 */
export function InstantSearch() {
    const [q, setQ] = useState("");
    const [results, setResults] = useState<ClientSearchResult[] | null>(null);
    const [ready, setReady] = useState(false);
    const dbRef = useRef<Awaited<ReturnType<typeof getClientDB>>>(null);

    useEffect(() => {
        let alive = true;
        getClientDB().then((db) => {
            if (!alive) return;
            dbRef.current = db;
            setReady(!!db); // only enhance if the WASM DB is available
        });
        return () => {
            alive = false;
        };
    }, []);

    useEffect(() => {
        if (!ready || !dbRef.current) return;
        if (!q.trim()) {
            setResults(null);
            return;
        }
        setResults(dbRef.current.search(q, "docs", 8));
    }, [q, ready]);

    return (
        <div style={{ position: "relative" }}>
            <input
                className="search"
                name="q"
                placeholder={ready ? "Search (instant)…" : "Search…"}
                aria-label="Search docs"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                autoComplete="off"
            />
            {results && results.length > 0 && (
                <div className="instant-results">
                    {results.map((r) => {
                        const [path, anchor] = r.id.split("#");
                        const slugs = path
                            .replace(/\.(md|mdx)$/, "")
                            .replace(/(^|\/)index$/, "");
                        const url = `/docs/${slugs}${anchor ? `#${anchor}` : ""}`;
                        const crumb = [...r.titles, r.title]
                            .filter(Boolean)
                            .join(" › ");
                        return (
                            <Link
                                key={r.id}
                                to={url}
                                className="instant-hit"
                                onClick={() => setQ("")}
                            >
                                <span className="instant-title">{crumb}</span>
                                <span className="instant-snip">
                                    {r.content.slice(0, 80)}
                                </span>
                            </Link>
                        );
                    })}
                </div>
            )}
            {ready && q && results && results.length === 0 && (
                <div className="instant-results">
                    <div className="instant-empty">No matches</div>
                </div>
            )}
        </div>
    );
}
