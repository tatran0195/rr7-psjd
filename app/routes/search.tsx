import { Form, Link, useLoaderData } from "react-router";

import { searchContent } from "~/lib/content.server";

import type { Route } from "./+types/search";

export function loader({ request }: Route.LoaderArgs) {
    const url = new URL(request.url);
    const q = url.searchParams.get("q") ?? "";
    const locale = url.searchParams.get("locale") ?? undefined;
    // Section-based weighted FTS5 search (server-side, from SQLite).
    const results = searchContent(q, locale);
    return { q, results };
}

export function meta({ data }: Route.MetaArgs) {
    return [{ title: data?.q ? `Search: ${data.q}` : "Search" }];
}

export default function Search() {
    const { q, results } = useLoaderData<typeof loader>();
    return (
        <div className="shell">
            <aside className="side">
                <div className="brand">📘 Fumadocs</div>
                <div className="sub">Search</div>
                <Form action="/search" method="get">
                    <input
                        className="search"
                        name="q"
                        defaultValue={q}
                        placeholder="Search…"
                    />
                </Form>
                <Link to="/docs">← Back to docs</Link>
            </aside>
            <div className="searchres">
                <h2>
                    {results.length} result{results.length === 1 ? "" : "s"} for
                    “{q}”
                </h2>
                {results.map((r) => {
                    // r.id is "path#anchor" (section) or "path"
                    const [path, anchor] = r.id.split("#");
                    const slugs = path
                        .replace(/\.(md|mdx)$/, "")
                        .replace(/(^|\/)index$/, "");
                    const url = `/docs/${slugs}${anchor ? `#${anchor}` : ""}`;
                    const crumb = [...r.titles, r.title]
                        .filter(Boolean)
                        .join(" › ");
                    return (
                        <div className="hit" key={r.id}>
                            <Link to={url}>
                                <strong>{crumb}</strong>
                            </Link>
                            <div className="crumb">
                                {path} · h{r.level}
                            </div>
                            {r.snippets?.content && (
                                <p
                                    dangerouslySetInnerHTML={{
                                        __html: r.snippets.content,
                                    }}
                                />
                            )}
                        </div>
                    );
                })}
                {results.length === 0 && q && (
                    <p className="muted">No matches.</p>
                )}
            </div>
        </div>
    );
}
