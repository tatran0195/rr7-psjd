import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
    index("routes/home.tsx"),
    // default-locale docs at /docs/*
    route("docs", "routes/docs.tsx", [
        index("routes/docs.index.tsx"),
        route("*", "routes/docs.page.tsx"),
    ]),
    // localized docs at /:locale/docs/* (e.g. /fr/docs/..., /zh/docs/...)
    route(":locale/docs", "routes/docs.tsx", { id: "docs-locale" }, [
        index("routes/docs.index.tsx", { id: "docs-index-locale" }),
        route("*", "routes/docs.page.tsx", { id: "docs-page-locale" }),
    ]),
    route("search", "routes/search.tsx"),
    // Real ProseMirror visual editor for a page (default + localized).
    route("edit/*", "routes/edit.tsx"),
    route(":locale/edit/*", "routes/edit.tsx", { id: "edit-locale" }),
    // Serve media files committed to the repo (public/media) at /media/*.
    route("media/*", "routes/media.tsx"),
    // Studio editor mounted inside the RR7 app (splat → resource/SSR route).
    route("_studio/*", "routes/studio.tsx"),
] satisfies RouteConfig;
