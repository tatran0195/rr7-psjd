/**
 * Studio client app (vanilla JS, no build/deps). The implementation lives in
 * `assets/client.js` (plain JS so regex `$1` replacements aren't mangled by TS
 * template literals) and is inlined into the HTML page at render time.
 *
 * Mirrors nuxt-studio's editor:
 *  - session + OAuth login screen
 *  - file tree with per-file draft status dots
 *  - code editor (raw markdown) + frontmatter form fields
 *  - IndexedDB draft layer (created / updated / deleted) merged for preview
 *  - live preview rendered from the merged content
 *  - publish → POST /api/publish (commit to git), conflict handling (409)
 *  - deploy-status badge polling (the post-publish "pending" state)
 */
// The client JS is embedded base64 (generated from assets/client.js by
// scripts/build-client-asset.ts). Base64 avoids both the `$1` template-literal
// mangling AND the `import ... with { type: 'text' }` attribute that Rollup
// (the RR7 build) doesn't support — so it works under Bun runtime and the build.
import { STUDIO_CLIENT_JS_B64 } from "./client.generated.ts";

export const STUDIO_CLIENT_JS: string =
    typeof Buffer !== "undefined"
        ? Buffer.from(STUDIO_CLIENT_JS_B64, "base64").toString("utf8")
        : atob(STUDIO_CLIENT_JS_B64);
