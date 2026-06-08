/**
 * Auth layer tests: crypto (state/PKCE), encrypted session, OAuth URL building,
 * and the login redirect setting state+PKCE cookies. Mirrors the security model
 * from nuxt-studio's server/utils/auth.ts.
 */
import { expect, test } from "bun:test";

import type { StudioServerConfig } from "../app/content/server/config.ts";
import {
    generateCodeChallenge,
    getRandomBytes,
    safeEqual,
} from "../app/content/server/crypto.ts";
import { createStudioServer } from "../app/content/server/index.ts";
import {
    createGitHubOAuth,
    createGitLabOAuth,
} from "../app/content/server/oauth.ts";
import {
    parseCookies,
    sealSession,
    serializeCookie,
    unsealSession,
} from "../app/content/server/session.ts";

test("getRandomBytes returns url-safe unique tokens", () => {
    const a = getRandomBytes(32);
    const b = getRandomBytes(32);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
});

test("PKCE code_challenge is deterministic S256 of verifier", async () => {
    const verifier = "fixed-verifier-value";
    const c1 = await generateCodeChallenge(verifier);
    const c2 = await generateCodeChallenge(verifier);
    expect(c1).toBe(c2);
    expect(c1).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(c1).not.toBe(verifier);
});

test("safeEqual compares correctly", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
});

test("session seal/unseal round-trips and rejects tampering/wrong secret", async () => {
    const data = {
        user: {
            name: "A",
            email: "a@b.c",
            provider: "github" as const,
            accessToken: "tok",
        },
    };
    const sealed = await sealSession(data, "secret1");
    expect(await unsealSession(sealed, "secret1")).toEqual(data);
    expect(await unsealSession(sealed, "wrong-secret")).toBe(null);
    expect(await unsealSession(`${sealed.slice(0, -4)}AAAA`, "secret1")).toBe(
        null,
    );
});

test("cookie parse/serialize", () => {
    const cookie = serializeCookie("x", "y z", {
        httpOnly: true,
        sameSite: "lax",
        maxAge: 60,
    });
    expect(cookie).toContain("x=y%20z");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Max-Age=60");
    expect(parseCookies("a=1; b=hello%20world")).toEqual({
        a: "1",
        b: "hello world",
    });
});

test("GitHub authorize URL has state + scope (no PKCE)", () => {
    const gh = createGitHubOAuth({
        clientId: "CID",
        clientSecret: "SEC",
        privateRepos: true,
    });
    const url = gh.buildAuthorizeUrl("https://app/cb", "STATE123", "CHALLENGE");
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe(
        "https://github.com/login/oauth/authorize",
    );
    expect(u.searchParams.get("state")).toBe("STATE123");
    expect(u.searchParams.get("scope")).toContain("repo");
    expect(u.searchParams.get("code_challenge")).toBe(null); // GitHub OAuth Apps: no PKCE
});

test("GitLab authorize URL includes PKCE S256 + self-host instance", () => {
    const gl = createGitLabOAuth({
        clientId: "AID",
        clientSecret: "SEC",
        instanceUrl: "https://gitlab.example.com",
        privateRepos: false,
    });
    const url = gl.buildAuthorizeUrl("https://app/cb", "STATE", "CHALLENGE");
    const u = new URL(url);
    expect(u.origin).toBe("https://gitlab.example.com");
    expect(u.searchParams.get("code_challenge")).toBe("CHALLENGE");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("scope")).toBe("read_api");
});

test("login route redirects to provider and sets state+pkce cookies", async () => {
    const cfg: StudioServerConfig = {
        dbPath: ":memory:",
        repository: {
            provider: "github",
            owner: "o",
            repo: "r",
            branch: "main",
            rootDir: "",
        },
        sessionSecret: "sek",
        devMode: false,
        oauth: createGitHubOAuth({ clientId: "CID", clientSecret: "SEC" }),
        secureCookies: false,
        route: "/_studio",
    };
    const server = createStudioServer(cfg);
    try {
        const res = await server.fetch(
            new Request("http://localhost/_studio/api/auth/login"),
        );
        expect(res.status).toBe(302);
        const loc = res.headers.get("location")!;
        expect(loc).toContain("github.com/login/oauth/authorize");
        const setCookies = res.headers.getSetCookie();
        expect(
            setCookies.some((c) => c.startsWith("studio-oauth-state=")),
        ).toBe(true);
        expect(setCookies.some((c) => c.startsWith("studio-oauth-pkce="))).toBe(
            true,
        );
        // state in cookie matches state in redirect URL
        const stateCookie = setCookies.find((c) =>
            c.startsWith("studio-oauth-state="),
        )!;
        const stateVal = decodeURIComponent(
            stateCookie.split("=")[1].split(";")[0],
        );
        expect(new URL(loc).searchParams.get("state")).toBe(stateVal);
    } finally {
        server.close();
    }
});

test("callback rejects mismatched OAuth state (CSRF guard)", async () => {
    const cfg: StudioServerConfig = {
        dbPath: ":memory:",
        repository: {
            provider: "github",
            owner: "o",
            repo: "r",
            branch: "main",
            rootDir: "",
        },
        sessionSecret: "sek",
        devMode: false,
        oauth: createGitHubOAuth({ clientId: "CID", clientSecret: "SEC" }),
        secureCookies: false,
        route: "/_studio",
    };
    const server = createStudioServer(cfg);
    try {
        const res = await server.fetch(
            new Request(
                "http://localhost/_studio/api/auth/callback?code=abc&state=EVIL",
                {
                    headers: {
                        cookie: "studio-oauth-state=GOOD; studio-oauth-pkce=v",
                    },
                },
            ),
        );
        expect(res.status).toBe(400);
        expect((await res.json()).error).toContain("Invalid OAuth state");
    } finally {
        server.close();
    }
});
