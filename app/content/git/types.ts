/**
 * Git provider types — mirrors nuxt-studio's `src/app/src/types/git.ts` and
 * `types/draft.ts` (production source), adapted to this Bun/SQLite prototype.
 *
 * Reference: github.com/nuxt-content/nuxt-studio
 *   src/app/src/types/git.ts
 *   src/app/src/types/draft.ts
 *   src/app/src/utils/providers/{github,gitlab,null}.ts
 *
 * Key production decisions reflected here:
 *  - One unified `GitProviderAPI` for GitHub + GitLab (+ a null/dev provider).
 *  - GitHub uses the Git Data API (blobs → tree → commit → update ref) so it can
 *    commit many files + deletions atomically in one commit.
 *  - GitLab uses the single batch Commits API with an `actions[]` array.
 *  - Draft status drives create/update/delete; pristine drafts are skipped.
 *  - Token format detection picks the right auth header per provider.
 *  - Self-hosted / enterprise instances supported via `instanceUrl`.
 */

export type GitProviderType = "github" | "gitlab";

/** Mirrors nuxt-studio DraftStatus enum. */
export enum DraftStatus {
    Deleted = "deleted",
    Created = "created",
    Updated = "updated",
    Pristine = "pristine",
}

export interface Repository {
    provider: GitProviderType | null;
    owner: string;
    repo: string;
    branch: string;
    rootDir: string;
    /** Override for self-hosted GitLab / GitHub Enterprise. */
    instanceUrl?: string;
}

export interface GitBaseOptions {
    owner: string;
    repo: string;
    branch: string;
    authorName: string;
    authorEmail: string;
}

export interface GitOptions extends GitBaseOptions {
    provider: GitProviderType | null;
    rootDir: string;
    token: string;
    instanceUrl?: string;
}

export interface CommitFilesOptions extends GitBaseOptions {
    files: RawFile[];
    message: string;
}

/** A single file in a commit payload. content=null for deletions. */
export interface RawFile {
    path: string;
    content: string | null;
    status: DraftStatus;
    encoding?: "utf-8" | "base64";
}

export interface CommitResult {
    success: boolean;
    commitSha: string;
    url: string;
}

export interface GitFile {
    provider: GitProviderType;
    name: string;
    path: string;
    sha: string;
    size: number;
    url: string;
    content?: string;
    encoding?: "utf-8" | "base64";
}

/** Feature namespace used to build file URLs (content vs media/public). */
export enum StudioFeature {
    Content = "content",
    Media = "media",
}

/** The unified API every provider implements (nuxt-studio GitProviderAPI). */
export interface GitProviderAPI {
    fetchFile(
        path: string,
        options?: { cached?: boolean },
    ): Promise<GitFile | null>;
    commitFiles(
        files: RawFile[],
        message: string,
    ): Promise<CommitResult | null>;
    getRepositoryUrl(): string;
    getBranchUrl(): string;
    getCommitUrl(sha: string): string;
    getFileUrl(feature: StudioFeature, fsPath: string): string;
    getRepositoryInfo(): {
        owner: string;
        repo: string;
        branch: string;
        provider: GitProviderType | null;
    };
}

/** Conflict detection result (nuxt-studio ContentConflict). */
export interface ContentConflict {
    path: string;
    remoteContent: string;
    localContent: string;
}
