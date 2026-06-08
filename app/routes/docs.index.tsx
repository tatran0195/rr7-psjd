import { useLoaderData } from "react-router";

import { loadPage } from "~/lib/content.server";

import type { Route } from "./+types/docs.index";

export function loader({ params }: Route.LoaderArgs) {
    // index.md renders as the docs landing page (empty slugs), locale-aware
    const page = loadPage([], (params as { locale?: string }).locale);
    return { page };
}

export function meta({ data }: Route.MetaArgs) {
    return [{ title: data?.page?.title ?? "Docs" }];
}

export default function DocsIndex() {
    const { page } = useLoaderData<typeof loader>();
    if (!page)
        return (
            <main className="content">
                <div className="prose">No index page.</div>
            </main>
        );
    return (
        <main className="content">
            <article
                className="prose"
                // biome-ignore lint/security/noDangerouslySetInnerHtml: <explanation>
                dangerouslySetInnerHTML={{ __html: page.html }}
            />
            <Toc toc={page.toc} />
        </main>
    );
}

function Toc({
    toc,
}: {
    toc: { title: string; url: string; depth: number }[];
}) {
    if (!toc.length) return <div />;
    return (
        <nav className="toc">
            <div className="t">On this page</div>
            {toc.map((it, i) => (
                <a key={i} href={it.url} className={it.depth >= 3 ? "d3" : ""}>
                    {it.title}
                </a>
            ))}
        </nav>
    );
}
