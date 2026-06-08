/**
 * Runtime source — THE SEAM.
 *
 * `sqliteSource()` returns a DynamicSource ({ files() }) matching the Fumadocs
 * contract from packages/core/src/source/source.ts. You feed it straight into
 * the unchanged Fumadocs `loader({ source })`.
 *
 * Because page bodies are rendered lazily from SQLite (never imported), the
 * bundler's module graph contains ZERO page modules → the build OOM is gone.
 */
import type { DbApi, FileRow } from "./db.ts";
import { defaultComponents, renderMdastToHtml } from "./render-react.tsx";
import type {
    DynamicSource,
    RenderedBody,
    StructuredData,
    TOCItem,
    VirtualFile,
    VirtualPage,
} from "./types.ts";

export interface SqliteSourceOptions {
    /** cache rendered bodies back into the `compiled` column on first render */
    cacheCompiled?: boolean;
    /** i18n: serve a specific locale (with fallback to default) */
    locale?: string;
    /** the configured default locale (required when `locale` is set) */
    defaultLocale?: string;
}

export function sqliteSource(
    api: DbApi,
    collection: string,
    options: SqliteSourceOptions = {},
): DynamicSource {
    const { cacheCompiled = true, locale, defaultLocale } = options;

    function toVirtualPage(row: FileRow): VirtualPage {
        const data = JSON.parse(row.frontmatter) as Record<string, unknown>;
        return {
            type: "page",
            path: row.path,
            absolutePath: row.abs_path,
            slugs: row.slugs ? (JSON.parse(row.slugs) as string[]) : undefined,
            data: {
                ...data,
                // lazy: TOC pulled from SQLite only when a page is actually viewed
                toc: (): TOCItem[] => (row.toc ? JSON.parse(row.toc) : []),
                // lazy: search index pulled only when search needs it
                structuredData: (): StructuredData =>
                    row.structured
                        ? JSON.parse(row.structured)
                        : { headings: [], contents: [] },
                // lazy: body rendered on demand and (optionally) cached — NEVER bundled
                body: (): RenderedBody =>
                    renderBody(api, row.id, cacheCompiled),
            },
        };
    }

    return {
        files(): VirtualFile[] {
            const out: VirtualFile[] = [];
            const pages =
                locale && defaultLocale
                    ? api.listPagesForLocale(collection, locale, defaultLocale)
                    : api.listPages(collection);
            for (const row of pages) out.push(toVirtualPage(row));
            for (const row of api.listMetas(collection)) {
                out.push({
                    type: "meta",
                    path: row.path,
                    absolutePath: row.abs_path,
                    data: JSON.parse(row.frontmatter),
                });
            }
            return out;
        },
    };
}

/**
 * Render a page body from the stored MDAST. If a cached render exists in the
 * `compiled` column, return it; otherwise render and (optionally) cache.
 *
 * In a real app the cached value would be a compiled MDX module string executed
 * via the AsyncFunction trick from fumadocs-mdx runtime/dynamic.ts; here we
 * cache rendered HTML to keep the prototype dependency-light.
 */
export function renderBody(
    api: DbApi,
    id: string,
    cache: boolean,
): RenderedBody {
    const row = api.getById(id);
    if (!row) throw new Error(`page not found: ${id}`);

    if (row.compiled) {
        return JSON.parse(row.compiled) as RenderedBody;
    }
    if (!row.mdast) return { html: "", toc: [] };

    const mdast = JSON.parse(row.mdast);
    // Real MDAST→React render (via hast-util-to-jsx-runtime, like fumadocs-core),
    // serialized to HTML for the cache + previews.
    const rendered = renderMdastToHtml(mdast, {
        components: defaultComponents,
    });
    if (cache) api.setCompiled(id, JSON.stringify(rendered));
    return rendered;
}

// ---- minimal loader()-like consumer to demonstrate parity ----

export interface PageTreeNode {
    name: string;
    url?: string;
    children?: PageTreeNode[];
    type: "page" | "folder";
}

/**
 * Build a Fumadocs-style page tree from a source. This mimics what the real
 * `loader()` produces, proving the SQLite source plugs in cleanly.
 */
export function buildPageTree(
    source: DynamicSource,
    baseUrl = "/docs",
): PageTreeNode {
    const files = source.files() as VirtualFile[];
    const pages = files.filter((f): f is VirtualPage => f.type === "page");
    const metas = new Map(
        files.filter((f) => f.type === "meta").map((m) => [m.path, m.data]),
    );

    const root: PageTreeNode = { name: "root", type: "folder", children: [] };

    for (const page of pages.sort((a, b) => a.path.localeCompare(b.path))) {
        const slugs = page.slugs ?? [];
        let cursor = root;
        for (let i = 0; i < slugs.length; i++) {
            const seg = slugs[i];
            const isLeaf = i === slugs.length - 1;
            if (isLeaf) {
                cursor.children!.push({
                    name: String(page.data.title ?? seg),
                    url: `${baseUrl}/${slugs.join("/")}`,
                    type: "page",
                });
            } else {
                let folder = cursor.children!.find(
                    (c) => c.type === "folder" && c.name === seg,
                );
                if (!folder) {
                    const metaTitle = (
                        metas.get(
                            `${slugs.slice(0, i + 1).join("/")}/meta.json`,
                        ) as any
                    )?.title;
                    folder = {
                        name: metaTitle ?? seg,
                        type: "folder",
                        children: [],
                    };
                    cursor.children!.push(folder);
                }
                cursor = folder;
            }
        }
        // root-level index page (no slugs)
        if (slugs.length === 0) {
            cursor.children!.push({
                name: String(page.data.title ?? "Index"),
                url: baseUrl,
                type: "page",
            });
        }
    }
    return root;
}

export function getPage(
    source: DynamicSource,
    slugs: string[],
): VirtualPage | undefined {
    const target = slugs.join("/");
    return (source.files() as VirtualFile[])
        .filter((f): f is VirtualPage => f.type === "page")
        .find((p) => (p.slugs ?? []).join("/") === target);
}
