/**
 * OAuth providers (GitHub + GitLab) — mirrors nuxt-studio's
 * `server/routes/auth/{github,gitlab}.get.ts` and `server/utils/auth.ts`
 * (`requestAccessToken`), adapted to a framework-agnostic Bun server.
 *
 * Flow per provider:
 *   1. authorize: redirect to provider with state (CSRF) + PKCE challenge
 *   2. callback:  validate state, exchange code (+ PKCE verifier) for a token
 *   3. fetch the user profile + a usable email
 *   4. store { user, accessToken } in the session (token reused for Git ops)
 */
import { ofetch } from "ofetch";
import { withoutTrailingSlash } from "ufo";

import type { GitProviderType } from "../git/types.ts";
import type { StudioUser } from "./session.ts";

export interface OAuthConfig {
    clientId: string;
    clientSecret: string;
    /** self-hosted GitLab / GitHub Enterprise base */
    instanceUrl?: string;
    /** request access to private repos (scopes) */
    privateRepos?: boolean;
}

export interface AuthorizeResult {
    url: string;
    state: string;
    codeVerifier: string;
}

export interface OAuthProvider {
    type: GitProviderType;
    buildAuthorizeUrl(
        redirectUri: string,
        state: string,
        codeChallenge: string,
    ): string;
    exchangeCode(
        code: string,
        redirectUri: string,
        codeVerifier: string,
    ): Promise<{ accessToken: string; scope?: string }>;
    fetchUser(accessToken: string): Promise<StudioUser>;
}

/** ofetch-based token exchange; intercept only 401 to surface provider errors. */
async function requestAccessToken(
    url: string,
    body: Record<string, string>,
): Promise<Record<string, any>> {
    return ofetch(url, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
        },
        body: new URLSearchParams(body).toString(),
    }).catch((error: any) => {
        if (error?.status === 401 && error?.data) return error.data;
        throw error;
    });
}

// ---------- GitHub ----------

export function createGitHubOAuth(config: OAuthConfig): OAuthProvider {
    const instanceUrl = withoutTrailingSlash(
        config.instanceUrl || "https://github.com",
    );
    const isEnterprise = new URL(instanceUrl).hostname !== "github.com";
    const apiBaseUrl = isEnterprise
        ? `${instanceUrl}/api/v3`
        : "https://api.github.com";
    const scope = config.privateRepos
        ? "repo read:user user:email"
        : "public_repo read:user user:email";

    return {
        type: "github",
        buildAuthorizeUrl(redirectUri, state, _codeChallenge) {
            // GitHub OAuth Apps don't support PKCE; state is the CSRF guard.
            const params = new URLSearchParams({
                client_id: config.clientId,
                redirect_uri: redirectUri,
                scope,
                state,
                allow_signup: "false",
            });
            return `${instanceUrl}/login/oauth/authorize?${params}`;
        },
        async exchangeCode(code, redirectUri, _codeVerifier) {
            const token = await requestAccessToken(
                `${instanceUrl}/login/oauth/access_token`,
                {
                    client_id: config.clientId,
                    client_secret: config.clientSecret,
                    code,
                    redirect_uri: redirectUri,
                },
            );
            if (token.error || !token.access_token) {
                throw new Error(
                    `GitHub OAuth error: ${token.error_description || token.error}`,
                );
            }
            return { accessToken: token.access_token, scope: token.scope };
        },
        async fetchUser(accessToken) {
            const $api = ofetch.create({
                baseURL: apiBaseUrl,
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    Accept: "application/vnd.github.v3+json",
                },
            });
            const user = await $api("/user");
            let email: string | null = user.email;
            if (!email) {
                const emails = await $api("/user/emails").catch(() => []);
                const primary = emails.find(
                    (e: any) => e.primary && e.verified,
                );
                email =
                    primary?.email ||
                    emails.find((e: any) => e.verified)?.email ||
                    null;
            }
            return {
                name: user.name || user.login,
                email: email || `${user.login}@users.noreply.github.com`,
                provider: "github",
                avatar: user.avatar_url,
                accessToken,
            };
        },
    };
}

// ---------- GitLab ----------

export function createGitLabOAuth(config: OAuthConfig): OAuthProvider {
    const instanceUrl = withoutTrailingSlash(
        config.instanceUrl || "https://gitlab.com",
    );
    const apiBaseUrl = `${instanceUrl}/api/v4`;
    const scope = config.privateRepos ? "api" : "read_api";

    return {
        type: "gitlab",
        buildAuthorizeUrl(redirectUri, state, codeChallenge) {
            // GitLab supports PKCE (S256).
            const params = new URLSearchParams({
                client_id: config.clientId,
                redirect_uri: redirectUri,
                response_type: "code",
                scope,
                state,
                code_challenge: codeChallenge,
                code_challenge_method: "S256",
            });
            return `${instanceUrl}/oauth/authorize?${params}`;
        },
        async exchangeCode(code, redirectUri, codeVerifier) {
            const token = await requestAccessToken(
                `${instanceUrl}/oauth/token`,
                {
                    client_id: config.clientId,
                    client_secret: config.clientSecret,
                    code,
                    grant_type: "authorization_code",
                    redirect_uri: redirectUri,
                    code_verifier: codeVerifier,
                },
            );
            if (token.error || !token.access_token) {
                throw new Error(
                    `GitLab OAuth error: ${token.error_description || token.error}`,
                );
            }
            return { accessToken: token.access_token, scope: token.scope };
        },
        async fetchUser(accessToken) {
            const $api = ofetch.create({
                baseURL: apiBaseUrl,
                headers: { Authorization: `Bearer ${accessToken}` },
            });
            const user = await $api("/user");
            return {
                name: user.name || user.username,
                email:
                    user.email || `${user.username}@users.noreply.gitlab.com`,
                provider: "gitlab",
                avatar: user.avatar_url,
                accessToken,
            };
        },
    };
}

export function createOAuthProvider(
    type: GitProviderType,
    config: OAuthConfig,
): OAuthProvider {
    return type === "gitlab"
        ? createGitLabOAuth(config)
        : createGitHubOAuth(config);
}
