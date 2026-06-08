/**
 * Full OAuth login flow test with a fake provider injected into the studio
 * server. Proves the production (non-dev) path: login → state/PKCE cookies →
 * callback validates + exchanges → encrypted session → authenticated access →
 * token never leaked → logout clears session.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs/promises";

import { collections, ROOT } from "../app/content/config.ts";
import { createDbApi, openDb } from "../app/content/db.ts";
import { index } from "../app/content/indexer.ts";
import type { StudioServerConfig } from "../app/content/server/config.ts";
import { createStudioServer } from "../app/content/server/index.ts";
import type { OAuthProvider } from "../app/content/server/oauth.ts";

const DB = "oauth-test.db";

// A fake OAuth provider that records the args and returns a known user.
const fakeProvider: OAuthProvider = {
    type: "github",
    buildAuthorizeUrl(redirectUri, state, codeChallenge) {
        return `https://fake/authorize?state=${state}&cc=${codeChallenge}&redirect=${encodeURIComponent(redirectUri)}`;
    },
    async exchangeCode(code) {
        if (code !== "good-code") throw new Error("bad code");
        return { accessToken: "SECRET-TOKEN-123" };
    },
    async fetchUser(accessToken) {
        return {
            name: "Ed Editor",
            email: "ed@acme.dev",
            provider: "github",
            accessToken,
        };
    },
};

const config: StudioServerConfig = {
    dbPath: DB,
    repository: {
        provider: "github",
        owner: "acme",
        repo: "docs",
        branch: "main",
        rootDir: "",
    },
    sessionSecret: "oauth-flow-secret",
    devMode: false, // production path
    oauth: fakeProvider,
    secureCookies: false,
    route: "/_studio",
};

let server: ReturnType<typeof createStudioServer>;

beforeAll(async () => {
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
    const api = createDbApi(openDb(DB));
    await index(api, { root: ROOT, collections, force: true });
    api.close();
    server = createStudioServer(config);
});
afterAll(async () => {
    server.close();
    for (const s of ["", "-wal", "-shm"]) await fs.rm(DB + s, { force: true });
});

function cookieHeader(setCookies: string[]): string {
    return setCookies.map((c) => c.split(";")[0]).join("; ");
}

test("unauthenticated access is blocked", async () => {
    const res = await server.fetch(
        new Request("http://localhost/_studio/api/content"),
    );
    expect(res.status).toBe(401);
});

test("login sets state+pkce cookies and redirects to the provider", async () => {
    const res = await server.fetch(
        new Request("http://localhost/_studio/api/auth/login"),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("https://fake/authorize");
    const sc = res.headers.getSetCookie();
    expect(sc.some((c) => c.startsWith("studio-oauth-state="))).toBe(true);
    expect(sc.some((c) => c.startsWith("studio-oauth-pkce="))).toBe(true);
});

test("full callback → session → authenticated access, token never leaked", async () => {
    // 1. login to get state+pkce cookies and the state value
    const login = await server.fetch(
        new Request("http://localhost/_studio/api/auth/login"),
    );
    const loginCookies = login.headers.getSetCookie();
    const state = decodeURIComponent(
        loginCookies
            .find((c) => c.startsWith("studio-oauth-state="))!
            .split("=")[1]
            .split(";")[0],
    );

    // 2. callback with matching state + good code
    const cb = await server.fetch(
        new Request(
            `http://localhost/_studio/api/auth/callback?code=good-code&state=${state}`,
            {
                headers: { cookie: cookieHeader(loginCookies) },
            },
        ),
    );
    expect(cb.status).toBe(302);
    expect(cb.headers.get("location")).toBe("/_studio");
    const sessionCookies = cb.headers.getSetCookie();
    expect(sessionCookies.some((c) => c.startsWith("studio-session="))).toBe(
        true,
    );

    const auth = cookieHeader(sessionCookies);

    // 3. authenticated content access now works
    const content = await server.fetch(
        new Request("http://localhost/_studio/api/content", {
            headers: { cookie: auth },
        }),
    );
    expect(content.status).toBe(200);

    // 4. session endpoint returns the user but NOT the access token
    const sess = await server.fetch(
        new Request("http://localhost/_studio/api/auth/session", {
            headers: { cookie: auth },
        }),
    );
    const data = await sess.json();
    expect(data.user.name).toBe("Ed Editor");
    expect(data.user.accessToken).toBeUndefined();
});

test("callback rejects a bad authorization code (401)", async () => {
    const login = await server.fetch(
        new Request("http://localhost/_studio/api/auth/login"),
    );
    const lc = login.headers.getSetCookie();
    const state = decodeURIComponent(
        lc
            .find((c) => c.startsWith("studio-oauth-state="))!
            .split("=")[1]
            .split(";")[0],
    );
    const cb = await server.fetch(
        new Request(
            `http://localhost/_studio/api/auth/callback?code=bad&state=${state}`,
            {
                headers: { cookie: cookieHeader(lc) },
            },
        ),
    );
    expect(cb.status).toBe(401);
});

test("logout clears the session", async () => {
    const res = await server.fetch(
        new Request("http://localhost/_studio/api/auth/logout", {
            method: "POST",
        }),
    );
    expect(res.status).toBe(200);
    expect(
        res.headers
            .getSetCookie()
            .some((c) => c.startsWith("studio-session=;")),
    ).toBe(true);
});
