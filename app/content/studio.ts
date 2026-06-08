/**
 * Studio publish path — now backed by the production-grade Git provider layer
 * (src/git/*), mirroring nuxt-studio's architecture:
 *
 *   draft layer  →  RawFile[]  →  gitProvider.api.commitFiles(files, message)
 *
 * Mirrors:
 *   - useContext PublishBranch: collect non-pristine drafts → commitFiles → revert.
 *   - utils/draft.ts checkConflict: compare local vs remote before publishing.
 *   - Repository auto-detection from CI env (git-providers docs).
 */

import type { DbApi } from "./db.ts";
import {
    buildGitOptions,
    type ContentConflict,
    DraftStatus,
    type GitProviderType,
    type RawFile,
    type Repository,
    type SessionUser,
    useGitProvider,
} from "./git/index.ts";
import { mdastToMarkdown } from "./parse.ts";

export { DraftStatus } from "./git/index.ts";

export interface Draft {
    /** db id: "collection:path" */
    id: string;
    /** git path, e.g. content/docs/x.md */
    path: string;
    status: DraftStatus;
    /**
     * Raw markdown produced by the editor (code editor or visual→markdown).
     * Mirrors nuxt-studio's `listAsRawFiles()` output: the editor serializes the
     * document to a content string that is committed verbatim.
     */
    content_md?: string;
    /** alternative source: structured frontmatter + MDAST (programmatic edits) */
    frontmatter?: Record<string, unknown>;
    mdast?: unknown;
    /**
     * Media draft: base64 (or data-URL) image bytes to commit. When set, the file
     * is committed with `encoding: 'base64'` (GitHub blob / GitLab base64 action).
     */
    base64?: string;
    /** content_hash the edit was based on (for conflict detection) */
    baseHash?: string;
}

/** Resolve a draft's committed markdown: prefer raw content_md, else render MDAST. */
function draftMarkdown(draft: Draft): string {
    if (typeof draft.content_md === "string") return draft.content_md;
    if (draft.mdast != null)
        return mdastToMarkdown(draft.mdast as never, draft.frontmatter);
    return "";
}

/** Render a draft to the RawFile shape commitFiles() expects. */
export function draftToRawFile(draft: Draft): RawFile {
    if (draft.status === DraftStatus.Deleted) {
        return { path: draft.path, content: null, status: DraftStatus.Deleted };
    }
    // media draft → base64 commit (providers normalize data-URLs)
    if (typeof draft.base64 === "string") {
        return {
            path: draft.path,
            content: draft.base64,
            status: draft.status,
            encoding: "base64",
        };
    }
    return {
        path: draft.path,
        content: draftMarkdown(draft),
        status: draft.status,
        encoding: "utf-8",
    };
}

/**
 * Conflict detection (nuxt-studio checkConflict): the remote file changed since
 * the draft's base. Here we compare against the DB's current content_hash, which
 * a production impl would cross-check with the provider's fetchFile() sha.
 */
export function checkConflict(
    api: DbApi,
    draft: Draft,
): ContentConflict | undefined {
    if (draft.status === DraftStatus.Deleted) return undefined;
    if (typeof draft.base64 === "string") return undefined; // binary media: no text conflict
    if (draft.baseHash == null) return undefined;
    const current = api.getById(draft.id);
    if (!current) return undefined; // created remotely-absent: no conflict here
    if (current.content_hash === draft.baseHash) return undefined;
    return {
        path: draft.path,
        remoteContent: current.content_md ?? "",
        localContent: draftMarkdown(draft),
    };
}

export interface PublishOptions {
    repository: Repository;
    user?: SessionUser;
    message: string;
    /** dev mode bypasses remote commits (writes to local FS / SQLite) */
    devMode?: boolean;
    /** prefix added to the commit message (nuxt-studio meta.git.commit.messagePrefix) */
    messagePrefix?: string;
}

export interface PublishResult {
    committed: boolean;
    commitSha?: string;
    url?: string;
    conflicts: ContentConflict[];
    reason?: string;
    provider: string;
}

/**
 * Full publish: detect conflicts → render drafts to RawFile[] → commit via the
 * selected provider → (caller) revert drafts to pristine on success.
 * Mirrors useContext PublishBranch end-to-end.
 */
export async function publish(
    api: DbApi,
    drafts: Draft[],
    options: PublishOptions,
): Promise<PublishResult> {
    const { repository, user, devMode = false } = options;
    const { name, api: git } = useGitProvider(
        buildGitOptions(repository, user),
        devMode,
    );

    const active = drafts.filter((d) => d.status !== DraftStatus.Pristine);

    // 1. conflict detection
    const conflicts: ContentConflict[] = [];
    for (const d of active) {
        const c = checkConflict(api, d);
        if (c) conflicts.push(c);
    }
    if (conflicts.length > 0) {
        return {
            committed: false,
            conflicts,
            reason: `${conflicts.length} conflict(s) — resolve before publishing`,
            provider: name,
        };
    }

    // 2. render drafts → RawFile[]
    const files = active.map(draftToRawFile);

    // 3. commit message (with optional prefix)
    const prefix = options.messagePrefix;
    const message = prefix
        ? `${prefix} ${options.message.trim()}`.trim()
        : options.message.trim();

    // 4. commit
    const result = await git.commitFiles(files, message);
    if (!result) {
        return {
            committed: false,
            conflicts: [],
            reason: devMode
                ? "dev mode: changes written locally, no remote commit"
                : "no token / no changes — commit skipped",
            provider: name,
        };
    }

    return {
        committed: result.success,
        commitSha: result.commitSha,
        url: result.url,
        conflicts: [],
        provider: name,
    };
}

/**
 * Auto-detect repository from CI env vars (Vercel / Netlify / GitHub Actions /
 * GitLab CI), per nuxt-studio's git-providers docs. Manual config takes
 * precedence; this only fills owner/repo/branch/provider when unset.
 */
export function autoDetectRepository(
    override: Partial<Repository> = {},
    env: Record<string, string | undefined> = process.env,
): Repository {
    let provider: GitProviderType | null = override.provider ?? null;
    let owner = override.owner ?? "";
    let repo = override.repo ?? "";
    let branch = override.branch ?? "";

    // GitHub Actions
    if (!owner && env.GITHUB_REPOSITORY) {
        const [o, r] = env.GITHUB_REPOSITORY.split("/");
        owner = o;
        repo = r;
        provider ||= "github";
        branch ||= env.GITHUB_REF_NAME ?? "";
    }
    // GitLab CI
    if (!owner && env.CI_PROJECT_PATH) {
        const parts = env.CI_PROJECT_PATH.split("/");
        repo = parts.pop()!;
        owner = parts.join("/");
        provider ||= "gitlab";
        branch ||= env.CI_COMMIT_REF_NAME ?? "";
    }
    // Vercel (GitHub-style slug)
    if (!owner && env.VERCEL_GIT_REPO_OWNER) {
        owner = env.VERCEL_GIT_REPO_OWNER;
        repo = env.VERCEL_GIT_REPO_SLUG ?? "";
        provider ||= (env.VERCEL_GIT_PROVIDER as GitProviderType) || "github";
        branch ||= env.VERCEL_GIT_COMMIT_REF ?? "";
    }
    // Netlify
    if (!owner && env.REPOSITORY_URL) {
        const m = env.REPOSITORY_URL.match(/[/:]([^/]+)\/([^/.]+)(?:\.git)?$/);
        if (m) {
            owner = m[1];
            repo = m[2];
        }
        provider ||= "github";
        branch ||= env.BRANCH ?? "";
    }

    return {
        provider: provider ?? "github",
        owner,
        repo,
        branch: branch || "main",
        rootDir: override.rootDir ?? "",
        instanceUrl: override.instanceUrl,
    };
}
