/**
 * Null provider for dev/local mode — mirrors nuxt-studio's
 * `src/app/src/utils/providers/null.ts`.
 *
 * In development, Git operations are bypassed entirely: changes are written
 * straight to the local filesystem (here, straight to SQLite), so commitFiles
 * is a no-op returning null.
 */
import type {
    CommitResult,
    GitFile,
    GitOptions,
    GitProviderAPI,
    RawFile,
} from "./types.ts";

export function createNullProvider(_options: GitOptions): GitProviderAPI {
    return {
        fetchFile: (
            _path: string,
            _opts: { cached?: boolean } = {},
        ): Promise<GitFile | null> => Promise.resolve(null),
        commitFiles: (
            _files: RawFile[],
            _message: string,
        ): Promise<CommitResult | null> => Promise.resolve(null),
        getRepositoryUrl: () => "",
        getBranchUrl: () => "",
        getCommitUrl: () => "",
        getFileUrl: () => "",
        getRepositoryInfo: () => ({
            owner: "",
            repo: "",
            branch: "",
            provider: null,
        }),
    };
}
