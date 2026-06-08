/**
 * Mounts the Studio editor + its API inside the RR7 app.
 *
 * We reuse the existing framework-agnostic Studio server (`createStudioServer`),
 * whose `fetch(Request): Response` handler already implements the UI, OAuth,
 * content API, publish, search, and pm-to-markdown. RR7 resource routes give us
 * raw `Request`/`Response`, so we just delegate. One handler serves both the
 * HTML UI and all `/_studio/api/*` calls (GET via loader, POST via action).
 */

import { getStudioServer } from "~/lib/studio.server";

import type { Route } from "./+types/studio";

export async function loader({ request }: Route.LoaderArgs) {
    return getStudioServer().fetch(request);
}

export async function action({ request }: Route.ActionArgs) {
    return getStudioServer().fetch(request);
}

// No default component: every /_studio/* response is produced by the Studio
// server's fetch handler (HTML or JSON), returned directly from the loader/action.
