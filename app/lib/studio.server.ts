/**
 * Server-only singleton of the Studio server, wired to the same content.db the
 * docs site reads. Config comes from env (STUDIO_* vars); dev mode bypasses auth.
 */
import path from "node:path";

import { loadServerConfig } from "~/content/server/config.ts";
import {
    createStudioServer,
    type StudioServer,
} from "~/content/server/index.ts";

let _server: StudioServer | null = null;

export function getStudioServer(): StudioServer {
    if (_server) return _server;
    const base = loadServerConfig();
    _server = createStudioServer({
        ...base,
        // content.db is at the prototype root (one dir up from the RR7 app cwd)
        dbPath: path.resolve(process.cwd(), base.dbPath),
        // default to dev mode (auth bypassed) unless explicitly disabled
        devMode: process.env.STUDIO_DEV !== "0",
    });
    return _server;
}
