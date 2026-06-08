/**
 * Git provider tests — mirror nuxt-studio's provider tests by mocking `ofetch`
 * and asserting the exact request sequence each provider makes.
 *
 *  - GitHub: Git Data API flow (refs → commits → blobs → trees → commits → ref).
 *  - GitLab: single batch /repository/commits with actions[].
 */
import { beforeEach, expect, mock, test } from "bun:test";

// ---- mock ofetch.create ----
let calls: Array<{ url: string; method: string; body?: any }> = [];

function makeHandler(provider: "github" | "gitlab") {
    return (url: string, opts?: { method?: string; body?: any }) => {
        const method = opts?.method ?? "GET";
        let body: any = opts?.body;
        if (typeof body === "string") {
            try {
                body = JSON.parse(body);
            } catch {
                /* keep */
            }
        }
        calls.push({ url, method, body });

        if (provider === "github") {
            if (url.startsWith("/git/refs/heads/") && method === "GET")
                return Promise.resolve({ object: { sha: "PARENT_SHA" } });
            if (url.startsWith("/git/commits/") && method === "GET")
                return Promise.resolve({ tree: { sha: "BASE_TREE_SHA" } });
            if (url === "/git/blobs" && method === "POST")
                return Promise.resolve({ sha: `BLOB_${calls.length}` });
            if (url === "/git/trees" && method === "POST")
                return Promise.resolve({ sha: "NEW_TREE_SHA" });
            if (url === "/git/commits" && method === "POST")
                return Promise.resolve({ sha: "NEW_COMMIT_SHA" });
            if (url.startsWith("/git/refs/heads/") && method === "PATCH")
                return Promise.resolve({});
            if (url === "/user")
                return Promise.resolve({
                    login: "bot",
                    name: "Bot",
                    email: "bot@x.io",
                });
        } else {
            if (url === "/repository/commits" && method === "POST")
                return Promise.resolve({ id: "GL_COMMIT_SHA" });
        }
        return Promise.reject(new Error(`unexpected ${method} ${url}`));
    };
}

let currentProvider: "github" | "gitlab" = "github";

mock.module("ofetch", () => ({
    ofetch: {
        create: () => makeHandler(currentProvider),
    },
}));

const { createGitHubProvider } = await import("../app/content/git/github.ts");
const { createGitLabProvider } = await import("../app/content/git/gitlab.ts");
const { DraftStatus } = await import("../app/content/git/types.ts");
const { resolveToken, buildGitOptions } = await import(
    "../app/content/git/index.ts"
);

beforeEach(() => {
    calls = [];
});

const baseGitHub = {
    provider: "github" as const,
    owner: "acme",
    repo: "docs",
    branch: "main",
    rootDir: "",
    authorName: "Ed",
    authorEmail: "ed@acme.dev",
    token: "ghp_oauth_token",
};

test("GitHub commitFiles runs the Git Data API sequence in order", async () => {
    currentProvider = "github";
    const p = createGitHubProvider(baseGitHub);
    const res = await p.commitFiles(
        [
            {
                path: "content/a.md",
                content: "# A",
                status: DraftStatus.Updated,
                encoding: "utf-8",
            },
            {
                path: "content/old.md",
                content: null,
                status: DraftStatus.Deleted,
            },
        ],
        "update docs",
    );

    expect(res).toEqual({
        success: true,
        commitSha: "NEW_COMMIT_SHA",
        url: "https://github.com/acme/docs/commit/NEW_COMMIT_SHA",
    });

    const seq = calls.map((c) => `${c.method} ${c.url.split("?")[0]}`);
    expect(seq).toEqual([
        "GET /git/refs/heads/main",
        "GET /git/commits/PARENT_SHA",
        "POST /git/blobs", // only the upserted file -> 1 blob (deletion uses sha:null)
        "POST /git/trees",
        "POST /git/commits",
        "PATCH /git/refs/heads/main",
    ]);

    // tree contains a null-sha deletion entry + a blob entry
    const tree = calls.find((c) => c.url === "/git/trees")!.body.tree;
    expect(tree).toContainEqual({
        path: "content/a.md",
        mode: "100644",
        type: "blob",
        sha: "BLOB_3",
    });
    expect(tree).toContainEqual({
        path: "content/old.md",
        mode: "100644",
        type: "blob",
        sha: null,
    });

    // commit message includes the co-author trailer
    const commitBody = calls.find((c) => c.url === "/git/commits")!.body;
    expect(commitBody.message).toContain("update docs");
    expect(commitBody.message).toContain("Co-authored-by:");
    expect(commitBody.parents).toEqual(["PARENT_SHA"]);
});

test('GitHub fine-grained PAT uses "token" auth and PAT-owner author', async () => {
    currentProvider = "github";
    const p = createGitHubProvider({
        ...baseGitHub,
        token: "github_pat_abc123",
    });
    await p.commitFiles(
        [
            {
                path: "content/a.md",
                content: "# A",
                status: DraftStatus.Created,
                encoding: "utf-8",
            },
        ],
        "add",
    );
    // /user was called to resolve PAT owner
    expect(calls.some((c) => c.url === "/user")).toBe(true);
    const commitBody = calls.find((c) => c.url === "/git/commits")!.body;
    expect(commitBody.author.email).toBe("bot@x.io"); // PAT owner becomes author
});

test("GitLab commitFiles posts a single batch commit with actions[]", async () => {
    currentProvider = "gitlab";
    const p = createGitLabProvider({
        provider: "gitlab",
        owner: "group",
        repo: "site",
        branch: "dev",
        rootDir: "",
        authorName: "Ed",
        authorEmail: "ed@acme.dev",
        token: "glpat-xxx",
        instanceUrl: "https://gitlab.example.com",
    });
    const res = await p.commitFiles(
        [
            {
                path: "content/a.md",
                content: "# A",
                status: DraftStatus.Created,
                encoding: "utf-8",
            },
            {
                path: "content/b.md",
                content: "# B",
                status: DraftStatus.Updated,
                encoding: "utf-8",
            },
            {
                path: "content/c.md",
                content: null,
                status: DraftStatus.Deleted,
            },
        ],
        "batch update",
    );

    expect(res).toEqual({
        success: true,
        commitSha: "GL_COMMIT_SHA",
        url: "https://gitlab.example.com/group/site/-/commit/GL_COMMIT_SHA",
    });
    expect(calls).toHaveLength(1);
    const body = calls[0].body;
    expect(body.branch).toBe("dev");
    expect(body.commit_message).toBe("batch update");
    expect(body.actions).toEqual([
        {
            action: "create",
            file_path: "content/a.md",
            content: "# A",
            encoding: "text",
        },
        {
            action: "update",
            file_path: "content/b.md",
            content: "# B",
            encoding: "text",
        },
        { action: "delete", file_path: "content/c.md" },
    ]);
});

test("GitLab normalizes data-URL base64 payloads", async () => {
    currentProvider = "gitlab";
    const p = createGitLabProvider({
        provider: "gitlab",
        owner: "g",
        repo: "s",
        branch: "main",
        rootDir: "",
        authorName: "Ed",
        authorEmail: "ed@acme.dev",
        token: "glpat-xxx",
    });
    await p.commitFiles(
        [
            {
                path: "public/x.svg",
                content: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
                status: DraftStatus.Created,
                encoding: "base64",
            },
        ],
        "add svg",
    );
    const action = calls[0].body.actions[0];
    expect(action.encoding).toBe("base64");
    expect(action.content).toBe("PHN2Zz48L3N2Zz4="); // data: prefix stripped
});

test("token resolution prefers OAuth session token, falls back to env PAT", () => {
    expect(
        resolveToken(
            "github",
            { name: "a", email: "a@b.c", accessToken: "oauth" },
            {},
        ),
    ).toBe("oauth");
    expect(
        resolveToken(
            "github",
            { name: "a", email: "a@b.c" },
            { STUDIO_GITHUB_TOKEN: "pat" },
        ),
    ).toBe("pat");
    expect(
        resolveToken("gitlab", undefined, { STUDIO_GITLAB_TOKEN: "glpat" }),
    ).toBe("glpat");
    expect(resolveToken("github", undefined, {})).toBe("");
});

test("buildGitOptions wires repo + user + env into provider options", () => {
    const opts = buildGitOptions(
        { provider: "github", owner: "o", repo: "r", branch: "", rootDir: "" },
        { name: "U", email: "u@x.io", accessToken: "tok" },
    );
    expect(opts.branch).toBe("main"); // default
    expect(opts.token).toBe("tok");
    expect(opts.authorName).toBe("U");
});
