/**
 * Media library — manage images/assets that live in the repo's public dir and
 * get committed to git alongside content (the providers already support base64).
 *
 * Like nuxt-studio's media management: list, upload, delete media; uploads are
 * stored as drafts (base64) and committed on publish via the git provider's
 * `encoding: 'base64'` path (GitHub blob / GitLab base64 action).
 *
 * A `media` table indexes the files on disk so the Studio UI can browse them.
 */
import path from "node:path";

import type { SqliteDatabase } from "./sqlite-driver.ts";

export interface MediaRow {
    /** path relative to the media dir, e.g. "images/logo.png" */
    path: string;
    /** public URL the site serves it at, e.g. "/images/logo.png" */
    url: string;
    mime: string;
    size: number;
    /** sha-256 of bytes for change detection */
    hash: string;
    updated_at: number;
}

const MIME: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
};

export const MEDIA_EXTENSIONS = Object.keys(MIME);

export function mimeOf(file: string): string {
    return MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

export function isMediaFile(file: string): boolean {
    return MEDIA_EXTENSIONS.includes(path.extname(file).toLowerCase());
}

export function createMediaTable(db: SqliteDatabase): void {
    db.exec(`
    CREATE TABLE IF NOT EXISTS media (
      path        TEXT PRIMARY KEY,
      url         TEXT NOT NULL,
      mime        TEXT NOT NULL,
      size        INTEGER NOT NULL,
      hash        TEXT NOT NULL,
      updated_at  INTEGER NOT NULL
    );
  `);
}

export interface MediaApi {
    list(): MediaRow[];
    get(p: string): MediaRow | null;
    upsert(row: MediaRow): void;
    remove(p: string): void;
}

export function createMediaApi(db: SqliteDatabase): MediaApi {
    createMediaTable(db);
    const stmtList = db.query("SELECT * FROM media ORDER BY path");
    const stmtGet = db.query("SELECT * FROM media WHERE path = ?");
    const stmtUpsert = db.query(`
    INSERT INTO media (path, url, mime, size, hash, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(path) DO UPDATE SET
      url=excluded.url, mime=excluded.mime, size=excluded.size,
      hash=excluded.hash, updated_at=excluded.updated_at
  `);
    const stmtDel = db.query("DELETE FROM media WHERE path = ?");
    return {
        list: () => stmtList.all() as MediaRow[],
        get: (p) => (stmtGet.get(p) as MediaRow) ?? null,
        upsert: (r) => {
            stmtUpsert.run(r.path, r.url, r.mime, r.size, r.hash, r.updated_at);
        },
        remove: (p) => {
            stmtDel.run(p);
        },
    };
}

/** Public URL for a media path under a media dir (default: served from root). */
export function mediaUrl(relPath: string, baseUrl = ""): string {
    return `${baseUrl}/${relPath}`.replace(/\/+/g, "/");
}

/** Scan a media directory and sync the `media` table (returns counts). */
export async function indexMedia(
    media: MediaApi,
    opts: { dir: string; baseUrl: string },
): Promise<{ upserted: number; deleted: number }> {
    const fs = await import("node:fs/promises");
    const crypto = await import("node:crypto");
    const seen = new Set<string>();
    let upserted = 0;
    let deleted = 0;

    async function walk(rel: string): Promise<void> {
        const abs = path.join(opts.dir, rel);
        let entries: import("node:fs").Dirent[];
        try {
            entries = await fs.readdir(abs, { withFileTypes: true });
        } catch {
            return; // dir doesn't exist yet
        }
        for (const e of entries) {
            const childRel = rel ? path.posix.join(rel, e.name) : e.name;
            if (e.isDirectory()) {
                await walk(childRel);
            } else if (isMediaFile(e.name)) {
                const bytes = await fs.readFile(path.join(opts.dir, childRel));
                const hash = crypto
                    .createHash("sha256")
                    .update(bytes)
                    .digest("hex");
                seen.add(childRel);
                const prev = media.get(childRel);
                if (!prev || prev.hash !== hash) {
                    media.upsert({
                        path: childRel,
                        url: mediaUrl(childRel, opts.baseUrl),
                        mime: mimeOf(childRel),
                        size: bytes.byteLength,
                        hash,
                        updated_at: Date.now(),
                    });
                    upserted++;
                }
            }
        }
    }
    await walk("");

    for (const row of media.list()) {
        if (!seen.has(row.path)) {
            media.remove(row.path);
            deleted++;
        }
    }
    return { upserted, deleted };
}

/** Git path for a media draft (media files live under the public/ dir). */
export function mediaGitPath(relPath: string, publicDir = "public"): string {
    return path.posix.join(publicDir, relPath);
}
