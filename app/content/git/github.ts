/**
 * GitHub Git provider — mirrors nuxt-studio's
 * `src/app/src/utils/providers/github.ts` (production source).
 *
 * Commit strategy: GitHub Git Data API. To commit N files (incl. deletions)
 * atomically in ONE commit:
 *   1. GET  /git/refs/heads/{branch}      → latest commit sha
 *   2. GET  /git/commits/{sha}            → base tree sha
 *   3. POST /git/blobs (per upserted file)→ blob shas (deletions use sha: null)
 *   4. POST /git/trees   (base_tree + entries)
 *   5. POST /git/commits (tree + parents + author)
 *   6. PATCH /git/refs/heads/{branch}     → move branch to new commit
 *
 * Auth header: fine-grained PATs ("github_pat_…") use `token …`; OAuth tokens
 * use `Bearer …`. Enterprise instances rewrite the API base to /api/v3.
 */
import { ofetch } from "ofetch";
import { joinURL, withoutTrailingSlash } from "ufo";

import {
    type CommitFilesOptions,
    type CommitResult,
    DraftStatus,
    type GitFile,
    type GitOptions,
    type GitProviderAPI,
    type RawFile,
    StudioFeature,
} from "./types.ts";

interface GitHubUser {
    login: string;
    email: string | null;
    name: string | null;
}

const NUXT_STUDIO_COAUTHOR =
    "Co-authored-by: Fumadocs Studio <noreply@fumadocs.local>";

export function createGitHubProvider(options: GitOptions): GitProviderAPI {
    const { owner, repo, token, branch, rootDir, authorName, authorEmail } =
        options;
    const gitFiles: Record<string, GitFile> = {};

    const instanceUrl = withoutTrailingSlash(
        options.instanceUrl || "https://github.com",
    );
    const isEnterprise = new URL(instanceUrl).hostname !== "github.com";
    const apiBaseUrl = isEnterprise
        ? `${instanceUrl}/api/v3`
        : "https://api.github.com";

    // fine-grained PATs => "token …"; OAuth tokens => "Bearer …"
    const isPAT = token.startsWith("github_pat_");
    const authHeader = isPAT ? `token ${token}` : `Bearer ${token}`;

    const $repositoryApi = ofetch.create({
        baseURL: `${apiBaseUrl}/repos/${owner}/${repo}`,
        headers: {
            Authorization: authHeader,
            Accept: "application/vnd.github.v3+json",
        },
    });
    const $userApi = ofetch.create({
        baseURL: apiBaseUrl,
        headers: {
            Authorization: authHeader,
            Accept: "application/vnd.github.v3+json",
        },
    });

    let cachedPATUser: GitHubUser | null = null;

    async function fetchAuthenticatedUser(): Promise<GitHubUser | null> {
        if (cachedPATUser) return cachedPATUser;
        try {
            const user = await $userApi("/user");
            let email = user.email;
            if (!email) {
                try {
                    const emails = await $userApi("/user/emails");
                    const primary = emails.find(
                        (e: any) => e.primary && e.verified,
                    );
                    email =
                        primary?.email ||
                        emails.find((e: any) => e.verified)?.email ||
                        null;
                } catch {
                    return null;
                }
            }
            cachedPATUser = {
                login: user.login,
                email,
                name: user.name || user.login,
            };
            return cachedPATUser;
        } catch {
            return null;
        }
    }

    async function fetchFile(
        path: string,
        { cached = false }: { cached?: boolean } = {},
    ): Promise<GitFile | null> {
        path = joinURL(rootDir, path);
        if (cached && gitFiles[path]) return gitFiles[path];
        try {
            const res = await $repositoryApi(`/contents/${path}?ref=${branch}`);
            const file: GitFile = { ...res, provider: "github" as const };
            if (cached) gitFiles[path] = file;
            return file;
        } catch (error) {
            if ((error as { status?: number }).status === 404) return null;
            throw error;
        }
    }

    async function commitFiles(
        files: RawFile[],
        message: string,
    ): Promise<CommitResult | null> {
        if (!token) return null;

        files = files
            .filter((f) => f.status !== DraftStatus.Pristine)
            .map((f) => ({ ...f, path: joinURL(rootDir, f.path) }));
        if (files.length === 0) return null;

        const coAuthors: string[] = [NUXT_STUDIO_COAUTHOR];
        let commitAuthorName = authorName;
        let commitAuthorEmail = authorEmail;

        // PATs: attribute commit to the PAT owner (so the email maps to a real
        // account) and keep the acting user as a co-author.
        if (isPAT) {
            const patUser = await fetchAuthenticatedUser();
            if (patUser?.email) {
                if (authorEmail && authorEmail !== patUser.email) {
                    coAuthors.push(
                        `Co-authored-by: ${authorName} <${authorEmail}>`,
                    );
                }
                commitAuthorName = patUser.name || patUser.login;
                commitAuthorEmail = patUser.email;
            }
        }

        const fullMessage = `${message}\n\n${coAuthors.join("\n")}`;

        return commitFilesToGitHub({
            owner,
            repo,
            branch,
            files,
            message: fullMessage,
            authorName: commitAuthorName,
            authorEmail: commitAuthorEmail,
        });
    }

    async function commitFilesToGitHub({
        owner,
        repo,
        branch,
        files,
        message,
        authorName,
        authorEmail,
    }: CommitFilesOptions): Promise<CommitResult> {
        // 1. latest commit sha
        const refData = await $repositoryApi(`/git/refs/heads/${branch}`);
        const latestCommitSha = refData.object.sha;
        // 2. base tree sha
        const commitData = await $repositoryApi(
            `/git/commits/${latestCommitSha}`,
        );
        const baseTreeSha = commitData.tree.sha;

        // 3. blobs + tree entries
        const tree: Array<Record<string, unknown>> = [];
        for (const file of files) {
            if (file.status === DraftStatus.Deleted) {
                tree.push({
                    path: file.path,
                    mode: "100644",
                    type: "blob",
                    sha: null,
                });
            } else {
                const blobData = await $repositoryApi(`/git/blobs`, {
                    method: "POST",
                    body: JSON.stringify({
                        content: file.content,
                        encoding: file.encoding ?? "utf-8",
                    }),
                });
                tree.push({
                    path: file.path,
                    mode: "100644",
                    type: "blob",
                    sha: blobData.sha,
                });
            }
        }

        // 4. new tree
        const treeData = await $repositoryApi(`/git/trees`, {
            method: "POST",
            body: JSON.stringify({ base_tree: baseTreeSha, tree }),
        });
        // 5. new commit
        const newCommit = await $repositoryApi(`/git/commits`, {
            method: "POST",
            body: JSON.stringify({
                message,
                tree: treeData.sha,
                parents: [latestCommitSha],
                author: {
                    name: authorName,
                    email: authorEmail,
                    date: new Date().toISOString(),
                },
            }),
        });
        // 6. move branch ref
        await $repositoryApi(`/git/refs/heads/${branch}`, {
            method: "PATCH",
            body: JSON.stringify({ sha: newCommit.sha }),
        });

        return {
            success: true,
            commitSha: newCommit.sha,
            url: `${instanceUrl}/${owner}/${repo}/commit/${newCommit.sha}`,
        };
    }

    return {
        fetchFile,
        commitFiles,
        getRepositoryUrl: () => `${instanceUrl}/${owner}/${repo}`,
        getBranchUrl: () => `${instanceUrl}/${owner}/${repo}/tree/${branch}`,
        getCommitUrl: (sha) => `${instanceUrl}/${owner}/${repo}/commit/${sha}`,
        getFileUrl: (feature: StudioFeature, fsPath: string) => {
            const featureDir =
                feature === StudioFeature.Content ? "content" : "public";
            const fullPath = joinURL(rootDir, featureDir, fsPath);
            return `${instanceUrl}/${owner}/${repo}/blob/${branch}/${fullPath}`;
        },
        getRepositoryInfo: () => ({
            owner,
            repo,
            branch,
            provider: "github" as const,
        }),
    };
}
