/**
 * Studio HTTP server (Bun) — the SSR layer mirroring nuxt-studio's Nitro routes.
 *
 * Routes:
 *   GET  /_studio                       → editor UI (single page)
 *   GET  /_studio/api/auth/login        → start OAuth (state + PKCE)
 *   GET  /_studio/api/auth/callback     → OAuth callback (validate, exchange, session)
 *   GET  /_studio/api/auth/session      → current session (no token leaked)
 *   POST /_studio/api/auth/logout       → clear session
 *   GET  /_studio/api/content           → list pages (tree + metadata)   [guarded]
 *   GET  /_studio/api/content/:id       → one page (frontmatter + mdast + md)   [guarded]
 *   POST /_studio/api/publish           → commit drafts to git           [guarded]
 *   GET  /_studio/api/deploy-status     → deployment/sync status
 *
 * Auth: requireStudioAuth() guards write/content routes; dev mode bypasses
 * (matching nuxt-studio, where dev writes straight to the filesystem).
 */

import { dumpManifest, readDumpBytes } from "../client-db/dump.ts";
import { createDbApi, type DbApi, openDb } from "../db.ts";
import { mdastToPM, pmToMdast } from "../editor/convert.ts";
import { DraftStatus } from "../git/index.ts";
import { indexMedia, isMediaFile, mediaGitPath } from "../media.ts";
import { mdastToMarkdown } from "../parse.ts";
import { buildPageTree, sqliteSource } from "../source.ts";
import { type Draft, publish } from "../studio.ts";
import { renderStudioApp } from "../studio-ui/render.ts";
import { loadServerConfig, type StudioServerConfig } from "./config.ts";
import { generateCodeChallenge, getRandomBytes, safeEqual } from "./crypto.ts";
import { consola } from "./log.ts";
import {
    clearSession,
    commitSession,
    deleteCookie,
    getSession,
    parseCookies,
    type SessionData,
    type StudioUser,
    serializeCookie,
} from "./session.ts";

const logger = consola.withTag("studio:server");
const _JSON_HEADERS = { "content-type": "application/json" };

function json(data: unknown, status = 200, extra?: Headers): Response {
    const headers = new Headers(extra);
    headers.set("content-type", "application/json");
    return new Response(JSON.stringify(data), { status, headers });
}

function redirect(location: string, headers?: Headers): Response {
    const h = new Headers(headers);
    h.set("location", location);
    return new Response(null, { status: 302, headers: h });
}

/** requireStudioAuth — mirrors nuxt-studio: dev bypass, else require session user. */
async function requireStudioAuth(
    req: Request,
    config: StudioServerConfig,
): Promise<StudioUser | null> {
    if (config.devMode) {
        return { name: "Local Dev", email: "dev@localhost", provider: null };
    }
    const session = await getSession(req, config.sessionSecret);
    return session.user ?? null;
}

export function createStudioServer(
    config: StudioServerConfig = loadServerConfig(),
) {
    const db = openDb(config.dbPath);
    const api = createDbApi(db);
    const base = config.route;

    async function handle(req: Request): Promise<Response> {
        const url = new URL(req.url);
        const path = url.pathname;

        // --- UI ---
        if (path === base || path === `${base}/`) {
            const session = await getSession(req, config.sessionSecret);
            return new Response(
                renderStudioApp({
                    base,
                    user: session.user ?? null,
                    devMode: config.devMode,
                    repository: config.repository,
                    hasOAuth: !!config.oauth,
                }),
                { headers: { "content-type": "text/html; charset=utf-8" } },
            );
        }

        // --- Auth: login ---
        if (path === `${base}/api/auth/login`) {
            if (!config.oauth) {
                return json(
                    {
                        error: "OAuth not configured. Use a PAT via env, or set client credentials.",
                    },
                    400,
                );
            }
            const state = getRandomBytes(32);
            const codeVerifier = getRandomBytes(32);
            const codeChallenge = await generateCodeChallenge(codeVerifier);
            const redirectUri = `${url.origin}${base}/api/auth/callback`;
            const authorizeUrl = config.oauth.buildAuthorizeUrl(
                redirectUri,
                state,
                codeChallenge,
            );

            const headers = new Headers();
            const cookieOpts = {
                httpOnly: true,
                secure: config.secureCookies,
                sameSite: "lax" as const,
                maxAge: 900,
            };
            headers.append(
                "set-cookie",
                serializeCookie("studio-oauth-state", state, cookieOpts),
            );
            headers.append(
                "set-cookie",
                serializeCookie("studio-oauth-pkce", codeVerifier, cookieOpts),
            );
            return redirect(authorizeUrl, headers);
        }

        // --- Auth: callback ---
        if (path === `${base}/api/auth/callback`) {
            if (!config.oauth)
                return json({ error: "OAuth not configured" }, 400);
            const code = url.searchParams.get("code");
            const receivedState = url.searchParams.get("state");
            const cookies = parseCookies(req.headers.get("cookie"));
            const storedState = cookies["studio-oauth-state"];
            const codeVerifier = cookies["studio-oauth-pkce"];

            const headers = new Headers();
            // consume single-use cookies
            headers.append("set-cookie", deleteCookie("studio-oauth-state"));
            headers.append("set-cookie", deleteCookie("studio-oauth-pkce"));

            if (!code || !receivedState)
                return json({ error: "Missing code/state" }, 400, headers);
            if (!storedState || !safeEqual(receivedState, storedState)) {
                return json(
                    {
                        error: "Invalid OAuth state (possible CSRF or expired login)",
                    },
                    400,
                    headers,
                );
            }

            try {
                const redirectUri = `${url.origin}${base}/api/auth/callback`;
                const { accessToken } = await config.oauth.exchangeCode(
                    code,
                    redirectUri,
                    codeVerifier ?? "",
                );
                const user = await config.oauth.fetchUser(accessToken);
                const session: SessionData = { user };
                await commitSession(
                    headers,
                    session,
                    config.sessionSecret,
                    config.secureCookies,
                );
                logger.success(
                    `logged in: ${user.name} <${user.email}> via ${user.provider}`,
                );
                return redirect(base, headers);
            } catch (e) {
                logger.error("OAuth callback failed", (e as Error).message);
                return json({ error: (e as Error).message }, 401, headers);
            }
        }

        // --- Auth: session (never leak the token) ---
        if (path === `${base}/api/auth/session`) {
            const user = await requireStudioAuth(req, config);
            if (!user) return json({ user: null });
            const { accessToken, ...safe } = user;
            return json({ user: safe, devMode: config.devMode });
        }

        // --- Auth: logout ---
        if (path === `${base}/api/auth/logout` && req.method === "POST") {
            const headers = new Headers();
            clearSession(headers);
            return json({ loggedOut: true }, 200, headers);
        }

        // --- Content: list ---
        if (path === `${base}/api/content`) {
            const user = await requireStudioAuth(req, config);
            if (!user) return json({ error: "Unauthorized" }, 401);
            const collection = url.searchParams.get("collection") ?? "docs";
            const source = sqliteSource(api, collection);
            const tree = buildPageTree(source, "/docs");
            const pages = api.listPages(collection).map((r) => ({
                id: r.id,
                path: r.path,
                title: JSON.parse(r.frontmatter).title ?? r.path,
            }));
            return json({ tree, pages });
        }

        // --- Search (section-based weighted FTS) ---
        if (path === `${base}/api/search`) {
            const user = await requireStudioAuth(req, config);
            if (!user) return json({ error: "Unauthorized" }, 401);
            const q = url.searchParams.get("q") ?? "";
            const collection = url.searchParams.get("collection") ?? "docs";
            if (!q.trim()) return json({ results: [] });
            const results = api.search(collection, q, {
                limit: 20,
                snippet: { columns: ["title", "content"] },
            });
            return json({ results });
        }

        // --- Media library: list ---
        if (path === `${base}/api/media` && req.method === "GET") {
            const user = await requireStudioAuth(req, config);
            if (!user) return json({ error: "Unauthorized" }, 401);
            return json({ items: api.media.list() });
        }

        // --- Media library: upload (base64) → write to disk, index, return draft ---
        if (path === `${base}/api/media` && req.method === "POST") {
            const user = await requireStudioAuth(req, config);
            if (!user) return json({ error: "Unauthorized" }, 401);
            const body = (await req.json().catch(() => ({}))) as {
                path?: string;
                base64?: string; // raw base64 or data URL
            };
            if (!body.path || !body.base64)
                return json({ error: "Missing path/base64" }, 400);
            const result = await uploadMedia(
                api,
                config,
                body.path,
                body.base64,
            );
            return json(result, "error" in result ? 400 : 200);
        }

        // --- Content: single page ---
        const pageMatch = path.match(
            new RegExp(`^${escapeRe(base)}/api/content/(.+)$`),
        );
        if (pageMatch) {
            const user = await requireStudioAuth(req, config);
            if (!user) return json({ error: "Unauthorized" }, 401);
            const id = decodeURIComponent(pageMatch[1]);
            const row = api.getById(id);
            if (!row) return json({ error: "Not found" }, 404);
            const mdast = row.mdast ? JSON.parse(row.mdast) : null;
            return json({
                id: row.id,
                path: row.path,
                frontmatter: JSON.parse(row.frontmatter),
                content_md: row.content_md,
                mdast,
                // ProseMirror/TipTap document for the visual editor
                pmdoc: mdast ? mdastToPM(mdast) : null,
                content_hash: row.content_hash,
            });
        }

        // --- Convert a ProseMirror doc back to markdown (visual editor save) ---
        if (path === `${base}/api/pm-to-markdown` && req.method === "POST") {
            const user = await requireStudioAuth(req, config);
            if (!user) return json({ error: "Unauthorized" }, 401);
            const body = (await req.json().catch(() => ({}))) as {
                pmdoc?: any;
                frontmatter?: any;
            };
            if (!body.pmdoc) return json({ error: "Missing pmdoc" }, 400);
            const markdown = mdastToMarkdown(
                pmToMdast(body.pmdoc),
                body.frontmatter,
            );
            return json({ markdown });
        }

        // --- Publish ---
        if (path === `${base}/api/publish` && req.method === "POST") {
            const user = await requireStudioAuth(req, config);
            if (!user) return json({ error: "Unauthorized" }, 401);
            const body = (await req.json().catch(() => ({}))) as {
                drafts?: Draft[];
                message?: string;
                messagePrefix?: string;
            };
            const drafts = (body.drafts ?? []).map((d) => ({
                ...d,
                status: d.status ?? DraftStatus.Updated,
            }));
            if (drafts.length === 0)
                return json({ error: "No drafts to publish" }, 400);

            const result = await publish(api, drafts, {
                repository: config.repository,
                user,
                message: body.message ?? "content update via studio",
                messagePrefix: body.messagePrefix,
                devMode: config.devMode,
            });
            // In dev mode, also write changes straight into the DB (filesystem analog).
            if (config.devMode) applyDraftsToDb(api, drafts);
            return json(result, result.conflicts.length > 0 ? 409 : 200);
        }

        // --- Client DB dump (browser WASM SQLite tier, nuxt/content-style) ---
        if (path === `${base}/api/db-manifest`) {
            const bytes = readDumpBytes(api.db, config.dbPath);
            const builtAt = Number(api.getMeta("last_index") ?? Date.now());
            return json(dumpManifest(bytes, builtAt));
        }
        if (path === `${base}/api/db-dump`) {
            const bytes = readDumpBytes(api.db, config.dbPath);
            const builtAt = api.getMeta("last_index") ?? "0";
            return new Response(bytes, {
                headers: {
                    "content-type": "application/octet-stream",
                    "content-length": String(bytes.byteLength),
                    // version by build so the client can cache and revalidate cheaply
                    etag: `"${builtAt}"`,
                    "cache-control": "public, max-age=0, must-revalidate",
                },
            });
        }

        // --- Deploy status (the "pending" state nuxt-studio shows post-publish) ---
        if (path === `${base}/api/deploy-status`) {
            const lastIndex = api.getMeta("last_index");
            const lastCommit = api.getMeta("last_commit");
            const pending =
                lastCommit != null &&
                (lastIndex == null || Number(lastIndex) < Number(lastCommit));
            return json({
                status: pending ? "pending" : "live",
                lastIndex: lastIndex ? Number(lastIndex) : null,
                lastCommit: lastCommit ? Number(lastCommit) : null,
            });
        }

        return json({ error: "Not found" }, 404);
    }

    return {
        config,
        api,
        fetch: handle,
        close: () => api.close(),
    };
}

export type StudioServer = ReturnType<typeof createStudioServer>;

function escapeRe(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Upload a media file: validate, write it to the media dir, (re)index it, and
 * return a media draft the client adds to its draft set (committed on publish as
 * a base64 file via the git provider).
 */
async function uploadMedia(
    api: DbApi,
    config: StudioServerConfig,
    relPath: string,
    base64OrDataUrl: string,
): Promise<
    { draft: Draft; item: import("../media.ts").MediaRow } | { error: string }
> {
    const fs = await import("node:fs/promises");
    const nodePath = await import("node:path");

    // sanitize: no traversal, must be a known media extension
    const clean = relPath.replace(/^\/+/, "").replace(/\.\.(\/|\\)/g, "");
    if (!isMediaFile(clean))
        return { error: `Unsupported media type: ${clean}` };

    const raw = base64OrDataUrl.includes(";base64,")
        ? base64OrDataUrl.slice(base64OrDataUrl.indexOf(";base64,") + 8)
        : base64OrDataUrl;
    const bytes = Buffer.from(raw, "base64");

    const abs = nodePath.join(config.mediaDir, clean);
    await fs.mkdir(nodePath.dirname(abs), { recursive: true });
    await fs.writeFile(abs, bytes);

    // refresh the index for this file
    await indexMedia(api.media, {
        dir: config.mediaDir,
        baseUrl: config.mediaBaseUrl,
    });
    const item = api.media.get(clean)!;

    // media files are committed under the public dir at <publicDir>/<mediaBaseUrl>/<path>
    const gitRel = mediaGitPath(
        `${config.mediaBaseUrl.replace(/^\//, "")}/${clean}`,
        config.publicDir,
    );
    const draft: Draft = {
        id: `media:${clean}`,
        path: gitRel,
        status: DraftStatus.Created,
        base64: raw,
    };
    return { draft, item };
}

/** Apply drafts directly into SQLite (dev-mode local write). */
function applyDraftsToDb(api: DbApi, drafts: Draft[]): void {
    for (const d of drafts) {
        const row = api.getById(d.id);
        if (!row) continue;
        if (d.status === DraftStatus.Deleted) {
            api.deleteFile(d.id);
        }
    }
    api.setMeta("last_commit", String(Date.now()));
}

// Run directly: `bun run src/server/index.ts`
if (import.meta.main) {
    const config = loadServerConfig();
    const server = createStudioServer(config);
    const port = Number(process.env.PORT ?? 4321);
    Bun.serve({ port, fetch: server.fetch });
    logger.box(
        `Fumadocs Studio running\n` +
            `→ http://localhost:${port}${config.route}\n` +
            `mode: ${config.devMode ? "development (auth bypassed)" : "production"}\n` +
            `repo: ${config.repository.provider}:${config.repository.owner}/${config.repository.repo}@${config.repository.branch}\n` +
            `oauth: ${config.oauth ? config.repository.provider : "none (PAT/env)"}`,
    );
}
