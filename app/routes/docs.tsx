import { Form, NavLink, Outlet, useLoaderData } from "react-router";

import { InstantSearch } from "~/components/InstantSearch";
import { normalizeLocale } from "~/content/i18n.ts";
import { getPageTree, i18n, type NavNode } from "~/lib/content.server";

import type { Route } from "./+types/docs";

export function loader({ params }: Route.LoaderArgs) {
    // `:locale` is present only on the localized route; default route → default locale.
    const locale = normalizeLocale(
        (params as { locale?: string }).locale,
        i18n,
    );
    // Page tree is built from SQLite (server-side), locale-aware with fallback.
    return {
        tree: getPageTree(locale),
        locale,
        locales: i18n.locales,
        defaultLocale: i18n.defaultLocale,
    };
}

function NavTree({ node }: { node: NavNode }) {
    return (
        <>
            {(node.children ?? []).map((child, i) =>
                child.type === "folder" ? (
                    <div key={i}>
                        <div className="nav-folder">{child.name}</div>
                        <NavTree node={child} />
                    </div>
                ) : (
                    <NavLink
                        key={i}
                        to={child.url!}
                        className={({ isActive }) => (isActive ? "active" : "")}
                        end
                    >
                        {child.name}
                    </NavLink>
                ),
            )}
        </>
    );
}

export default function DocsLayout() {
    const { tree, locale, locales, defaultLocale } =
        useLoaderData<typeof loader>();
    const base = locale === defaultLocale ? "/docs" : `/${locale}/docs`;
    return (
        <div className="shell">
            <aside className="side">
                <div className="brand">📘 Fumadocs</div>
                <div className="sub">SQLite + React Router v7</div>
                <div className="locale-switch">
                    {locales.map((l) => {
                        const url =
                            l === defaultLocale ? "/docs" : `/${l}/docs`;
                        return (
                            <a
                                key={l}
                                href={url}
                                className={l === locale ? "active" : ""}
                            >
                                {l.toUpperCase()}
                            </a>
                        );
                    })}
                </div>
                <Form action="/search" method="get">
                    {locale !== defaultLocale && (
                        <input type="hidden" name="locale" value={locale} />
                    )}
                    <InstantSearch />
                </Form>
                <nav className="nav">
                    <NavTree node={tree} />
                </nav>
                <div style={{ marginTop: 20, fontSize: 12 }}>
                    <a className="studio-link" href="/_studio">
                        ✎ Open Studio editor
                    </a>
                </div>
            </aside>
            <Outlet context={{ locale, base }} />
        </div>
    );
}
