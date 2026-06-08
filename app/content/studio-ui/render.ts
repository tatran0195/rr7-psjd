/**
 * Server-side renderer for the Studio editor page. Produces a single self-
 * contained HTML document with inline CSS + JS (no external resources), so it
 * works in sandboxed previews and offline. Mirrors nuxt-studio's editor concept:
 * file tree + code/visual editor + IndexedDB drafts + live merged preview +
 * publish-to-git, scoped to this prototype.
 */
import type { Repository } from "../git/index.ts";
import type { StudioUser } from "../server/session.ts";
import { STUDIO_CLIENT_JS } from "./client.ts";
import { STUDIO_CSS } from "./styles.ts";

export interface RenderOptions {
    base: string;
    user: StudioUser | null;
    devMode: boolean;
    repository: Repository;
    hasOAuth: boolean;
}

export function renderStudioApp(opts: RenderOptions): string {
    const bootData = JSON.stringify({
        base: opts.base,
        user: opts.user
            ? {
                  name: opts.user.name,
                  email: opts.user.email,
                  provider: opts.user.provider,
                  avatar: opts.user.avatar,
              }
            : null,
        devMode: opts.devMode,
        repository: {
            provider: opts.repository.provider,
            owner: opts.repository.owner,
            repo: opts.repository.repo,
            branch: opts.repository.branch,
        },
        hasOAuth: opts.hasOAuth,
    }).replace(/</g, "\\u003c");

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Fumadocs Studio</title>
<style>${STUDIO_CSS}</style>
</head>
<body>
<div id="app"><div class="loading">Loading Studio…</div></div>
<script>window.__STUDIO__ = ${bootData};</script>
<script>${STUDIO_CLIENT_JS}</script>
</body>
</html>`;
}
