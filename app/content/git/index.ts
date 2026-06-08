/**
 * Unified Git provider factory + token resolution.
 *
 * Mirrors nuxt-studio's:
 *   - `src/app/src/composables/useGitProvider.ts` (provider selection, dev mode)
 *   - `src/module/src/runtime/server/utils/session.ts` (token precedence:
 *      OAuth token from user session  →  fallback to env PAT)
 *
 * Production precedence (nuxt-studio): a per-user OAuth token from the session is
 * preferred; if absent (Google/Custom auth), fall back to STUDIO_<PROVIDER>_TOKEN.
 */
import { createGitHubProvider } from "./github.ts";
import { createGitLabProvider } from "./gitlab.ts";
import { createNullProvider } from "./null.ts";
import type {
    GitOptions,
    GitProviderAPI,
    GitProviderType,
    Repository,
} from "./types.ts";

export * from "./types.ts";

export { createGitHubProvider, createGitLabProvider, createNullProvider };

export function getProviderName(provider: GitProviderType | null): string {
    return provider === "github"
        ? "GitHub"
        : provider === "gitlab"
          ? "GitLab"
          : "Local";
}

function createProvider(
    provider: GitProviderType | null,
    options: GitOptions,
): GitProviderAPI {
    switch (provider) {
        case "gitlab":
            return createGitLabProvider(options);
        case "github":
            return createGitHubProvider(options);
        default:
            return createNullProvider(options);
    }
}

export interface UseGitProvider {
    name: string;
    api: GitProviderAPI;
}

/**
 * In dev mode, force the null provider (no remote commits) — matches
 * `useGitProvider(options, devMode)` in nuxt-studio.
 */
export function useGitProvider(
    options: GitOptions,
    devMode = false,
): UseGitProvider {
    const provider = devMode ? null : options.provider;
    return {
        name: getProviderName(provider),
        api: createProvider(provider, options),
    };
}

export interface SessionUser {
    name: string;
    email: string;
    /** OAuth access token captured at login (GitHub/GitLab OAuth auth providers). */
    accessToken?: string;
}

export interface ResolveTokenEnv {
    STUDIO_GITHUB_TOKEN?: string;
    STUDIO_GITLAB_TOKEN?: string;
}

/**
 * Resolve the token used for Git operations, mirroring nuxt-studio precedence:
 *   1. user.accessToken (OAuth token from the authenticated session)
 *   2. env PAT for the provider (STUDIO_GITHUB_TOKEN / STUDIO_GITLAB_TOKEN)
 */
export function resolveToken(
    provider: GitProviderType | null,
    user: SessionUser | undefined,
    env: ResolveTokenEnv,
): string {
    if (user?.accessToken) return user.accessToken;
    if (provider === "github") return env.STUDIO_GITHUB_TOKEN ?? "";
    if (provider === "gitlab") return env.STUDIO_GITLAB_TOKEN ?? "";
    return "";
}

/**
 * Build full GitOptions from a Repository config + session user + env, the way
 * the module wires runtimeConfig + session into a provider instance.
 */
export function buildGitOptions(
    repo: Repository,
    user: SessionUser | undefined,
    env: ResolveTokenEnv = process.env as ResolveTokenEnv,
): GitOptions {
    return {
        provider: repo.provider,
        owner: repo.owner,
        repo: repo.repo,
        branch: repo.branch || "main",
        rootDir: repo.rootDir || "",
        instanceUrl: repo.instanceUrl,
        token: resolveToken(repo.provider, user, env),
        authorName: user?.name ?? "Fumadocs Studio",
        authorEmail: user?.email ?? "noreply@fumadocs.local",
    };
}
