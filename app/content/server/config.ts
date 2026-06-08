/**
 * Studio server config — mirrors the `studio` runtimeConfig in nuxt-studio
 * (repository + auth + dev mode), resolved from env with auto-detection.
 */
import path from "node:path";

import { MEDIA_BASE_URL, MEDIA_DIR, PUBLIC_DIR } from "../config.ts";
import type { Repository } from "../git/index.ts";
import { autoDetectRepository } from "../studio.ts";
import { createOAuthProvider, type OAuthProvider } from "./oauth.ts";

export interface StudioServerConfig {
    /** content database path */
    dbPath: string;
    /** repository to commit to */
    repository: Repository;
    /** secret used to encrypt the session cookie */
    sessionSecret: string;
    /** dev mode: bypass auth + commit straight to local FS/SQLite */
    devMode: boolean;
    /** OAuth provider (github/gitlab), or null when using env PAT only */
    oauth: OAuthProvider | null;
    /** mark cookies Secure (true behind HTTPS) */
    secureCookies: boolean;
    /** studio admin route prefix */
    route: string;
    /** media library: absolute dir on disk, public base URL, git path prefix */
    mediaDir: string;
    mediaBaseUrl: string;
    publicDir: string;
}

export function loadServerConfig(env = process.env): StudioServerConfig {
    const repository = autoDetectRepository(
        {
            provider:
                (env.STUDIO_GIT_PROVIDER as Repository["provider"]) ??
                undefined,
            owner: env.STUDIO_GIT_OWNER ?? undefined,
            repo: env.STUDIO_GIT_REPO ?? undefined,
            branch: env.STUDIO_GIT_BRANCH ?? undefined,
            rootDir: env.STUDIO_GIT_ROOTDIR ?? undefined,
            instanceUrl:
                env.STUDIO_GITLAB_INSTANCE_URL ??
                env.STUDIO_GITHUB_INSTANCE_URL ??
                undefined,
        },
        env,
    );

    const devMode = env.STUDIO_DEV === "1" || env.NODE_ENV === "development";
    const provider = repository.provider;

    // Build OAuth provider if client credentials are present for that provider.
    let oauth: OAuthProvider | null = null;
    if (
        provider === "github" &&
        env.STUDIO_GITHUB_CLIENT_ID &&
        env.STUDIO_GITHUB_CLIENT_SECRET
    ) {
        oauth = createOAuthProvider("github", {
            clientId: env.STUDIO_GITHUB_CLIENT_ID,
            clientSecret: env.STUDIO_GITHUB_CLIENT_SECRET,
            instanceUrl: env.STUDIO_GITHUB_INSTANCE_URL,
            privateRepos: env.STUDIO_GIT_PRIVATE !== "false",
        });
    } else if (
        provider === "gitlab" &&
        env.STUDIO_GITLAB_APPLICATION_ID &&
        env.STUDIO_GITLAB_APPLICATION_SECRET
    ) {
        oauth = createOAuthProvider("gitlab", {
            clientId: env.STUDIO_GITLAB_APPLICATION_ID,
            clientSecret: env.STUDIO_GITLAB_APPLICATION_SECRET,
            instanceUrl: env.STUDIO_GITLAB_INSTANCE_URL,
            privateRepos: env.STUDIO_GIT_PRIVATE !== "false",
        });
    }

    return {
        dbPath: env.STUDIO_DB_PATH ?? "content.db",
        repository,
        sessionSecret:
            env.STUDIO_SESSION_SECRET ??
            "dev-only-insecure-secret-change-me-in-production-please",
        devMode,
        oauth,
        secureCookies: env.STUDIO_SECURE_COOKIES === "1",
        route: env.STUDIO_ROUTE ?? "/_studio",
        mediaDir: path.resolve(
            process.cwd(),
            env.STUDIO_MEDIA_DIR ?? MEDIA_DIR,
        ),
        mediaBaseUrl: env.STUDIO_MEDIA_BASE_URL ?? MEDIA_BASE_URL,
        publicDir: env.STUDIO_PUBLIC_DIR ?? PUBLIC_DIR,
    };
}
