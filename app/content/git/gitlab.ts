/**
 * GitLab Git provider — mirrors nuxt-studio's
 * `src/app/src/utils/providers/gitlab.ts` (production source).
 *
 * Commit strategy: GitLab's single batch Commits API. One POST to
 * /projects/{id}/repository/commits with an `actions[]` array (create / update /
 * delete) commits everything atomically — simpler than GitHub's multi-step flow.
 *
 * Auth header: PATs ("glpat-…") use `PRIVATE-TOKEN`; OAuth tokens use `Bearer`.
 * Project id is the URL-encoded "owner/repo". Self-hosted via instanceUrl.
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

/**
 * GitLab `encoding: "base64"` actions expect a raw base64 payload; uploads often
 * arrive as full data URLs ("data:image/png;base64,AAAA"). Strip the prefix.
 */
function normalizeGitLabBase64Payload(content: string): string {
    if (!content.startsWith("data:")) return content;
    const marker = ";base64,";
    const i = content.indexOf(marker);
    return i === -1 ? content : content.slice(i + marker.length);
}

export function createGitLabProvider(options: GitOptions): GitProviderAPI {
    const {
        owner,
        repo,
        token,
        branch,
        rootDir,
        authorName,
        authorEmail,
        instanceUrl = "https://gitlab.com",
    } = options;
    const gitFiles: Record<string, GitFile> = {};

    const normalizedInstanceUrl = withoutTrailingSlash(instanceUrl);
    const projectPath = encodeURIComponent(`${owner}/${repo}`);
    const baseURL = `${normalizedInstanceUrl}/api/v4`;

    // glpat- => PRIVATE-TOKEN header; OAuth => Bearer
    const headers: Record<string, string> = token?.startsWith("glpat-")
        ? { "PRIVATE-TOKEN": token }
        : { Authorization: `Bearer ${token}` };

    const $api = ofetch.create({
        baseURL: `${baseURL}/projects/${projectPath}`,
        headers,
    });

    async function fetchFile(
        path: string,
        { cached = false }: { cached?: boolean } = {},
    ): Promise<GitFile | null> {
        path = joinURL(rootDir, path);
        if (cached && gitFiles[path]) return gitFiles[path];
        try {
            const encodedPath = encodeURIComponent(path);
            const meta = await $api(
                `/repository/files/${encodedPath}?ref=${branch}`,
            );
            const gitFile: GitFile = {
                name: path.split("/").pop() || path,
                path,
                sha: meta.blob_id,
                size: meta.size,
                url: meta.file_path,
                content: meta.content, // base64
                encoding: "base64" as const,
                provider: "gitlab" as const,
            };
            if (cached) gitFiles[path] = gitFile;
            return gitFile;
        } catch (error) {
            if ((error as { status?: number }).status === 404) return null;
            throw error;
        }
    }

    function commitFiles(
        files: RawFile[],
        message: string,
    ): Promise<CommitResult | null> {
        if (!token) return Promise.resolve(null);
        files = files
            .filter((f) => f.status !== DraftStatus.Pristine)
            .map((f) => ({ ...f, path: joinURL(rootDir, f.path) }));
        if (files.length === 0) return Promise.resolve(null);
        return commitFilesToGitLab({
            owner,
            repo,
            branch,
            files,
            message,
            authorName,
            authorEmail,
        });
    }

    async function commitFilesToGitLab({
        branch,
        files,
        message,
        authorName,
        authorEmail,
    }: CommitFilesOptions): Promise<CommitResult> {
        const actions = files.map((file) => {
            if (file.status === DraftStatus.Deleted) {
                return { action: "delete", file_path: file.path };
            }
            const useBase64 = file.encoding === "base64";
            const raw = file.content ?? "";
            const content = useBase64 ? normalizeGitLabBase64Payload(raw) : raw;
            const action =
                file.status === DraftStatus.Created ? "create" : "update";
            return {
                action,
                file_path: file.path,
                content,
                encoding: useBase64 ? "base64" : "text",
            };
        });

        const commitData = await $api(`/repository/commits`, {
            method: "POST",
            body: {
                branch,
                commit_message: message,
                actions,
                author_name: authorName,
                author_email: authorEmail,
            },
        });

        return {
            success: true,
            commitSha: commitData.id,
            url: `${normalizedInstanceUrl}/${owner}/${repo}/-/commit/${commitData.id}`,
        };
    }

    return {
        fetchFile,
        commitFiles,
        getRepositoryUrl: () => `${normalizedInstanceUrl}/${owner}/${repo}`,
        getBranchUrl: () =>
            `${normalizedInstanceUrl}/${owner}/${repo}/-/tree/${branch}`,
        getCommitUrl: (sha) =>
            `${normalizedInstanceUrl}/${owner}/${repo}/-/commit/${sha}`,
        getFileUrl: (feature: StudioFeature, fsPath: string) => {
            const featureDir =
                feature === StudioFeature.Content ? "content" : "public";
            const fullPath = joinURL(rootDir, featureDir, fsPath);
            return `${normalizedInstanceUrl}/${owner}/${repo}/-/blob/${branch}/${fullPath}`;
        },
        getRepositoryInfo: () => ({
            owner,
            repo,
            branch,
            provider: "gitlab" as const,
        }),
    };
}
