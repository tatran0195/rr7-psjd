/**
 * Serves media files from the repo's media dir (public/media at the prototype
 * root). A resource route streaming bytes with the right content-type — these
 * are the assets the Studio media library uploads and commits to git.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import { MEDIA_DIR } from "~/content/config.ts";
import { isMediaFile, mimeOf } from "~/content/media.ts";

import type { Route } from "./+types/media";

export async function loader({ params }: Route.LoaderArgs) {
    const rel = (params["*"] ?? "").replace(/\.\.(\/|\\)/g, "");
    if (!rel || !isMediaFile(rel))
        throw new Response("Not Found", { status: 404 });
    // media dir is at the prototype root (one dir up from the RR7 app cwd)
    const abs = path.resolve(process.cwd(), MEDIA_DIR, rel);
    try {
        const bytes = await readFile(abs);
        return new Response(bytes, {
            headers: {
                "content-type": mimeOf(rel),
                "cache-control": "public, max-age=3600",
            },
        });
    } catch {
        throw new Response("Not Found", { status: 404 });
    }
}
