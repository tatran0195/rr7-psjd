import { Link, useLoaderData } from "react-router";

import { loadPage } from "~/lib/content.server";

import type { Route } from "./+types/docs.page";

export function loader({ params }: Route.LoaderArgs) {
    // `*` splat → params['*'] is the slug path, e.g. "guides/getting-started"
    const splat = params["*"] ?? "";
    const slugs = splat.split("/").filter(Boolean);
    const locale = (params as { locale?: string }).locale;
    const page = loadPage(slugs, locale);
    if (!page) {
        throw new Response("Not Found", { status: 404 });
    }
    const editBase = locale ? `/${locale}/edit` : "/edit";
    return { page, slug: slugs.join("/"), editBase };
}

export function meta({ data }: Route.MetaArgs) {
    return [
        { title: data?.page?.title ?? "Docs" },
        ...(data?.page?.description
            ? [{ name: "description", content: data.page.description }]
            : []),
    ];
}

export default function DocPage() {
    const { page, slug, editBase } = useLoaderData<typeof loader>();
    return (
        <main className="content">
            <article className="prose">
                <div style={{ textAlign: "right" }}>
                    <Link className="edit-link" to={`${editBase}/${slug}`}>
                        ✎ Edit (ProseMirror)
                    </Link>
                </div>
                <div dangerouslySetInnerHTML={{ __html: page.html }} />
            </article>
            {page.toc.length > 0 && (
                <nav className="toc">
                    <div className="t">On this page</div>
                    {page.toc.map((it, i) => (
                        <a
                            key={i}
                            href={it.url}
                            className={it.depth >= 3 ? "d3" : ""}
                        >
                            {it.title}
                        </a>
                    ))}
                </nav>
            )}
        </main>
    );
}
