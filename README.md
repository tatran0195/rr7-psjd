# fumadocs-rr7

A **single React Router v7 (framework mode)** app: a git-based docs CMS that puts
content in **SQLite** (not the JS bundle) and renders it lazily via SSR loaders —
the `nuxt/content` + `nuxt/studio` model, built on **Bun + SQLite**, fixing
Fumadocs' build-time OOM.

Everything lives in one repo (no separate content package): the content layer is
`app/content/`, the framework app is `app/` + routes, served by React Router v7.

```bash
bun install          # use --no-cache if deps look incomplete
bun run dev          # http://localhost:3000  → /docs, /fr/docs, /search, /edit/*, /_studio
bun run build && bun run start   # production (SSR, under Bun)
bun test             # 95 tests
bun run smoke        # build + 17 end-to-end HTTP checks
```

## Why this fixes the OOM

Fumadocs MDX inlines every compiled page into one statically-imported
`.source/server.ts`, so the bundler holds the whole content tree in memory →
heap OOM. Here, content is parsed into **SQLite at build** and **page bodies
render lazily in SSR loaders** — the client bundle imports **zero** page modules,
so build memory is ~constant in content size.

## Layout

```
app/
  root.tsx, entry.{client,server}.tsx   # RR7 shell (Bun-compatible SSR)
  routes.ts                             # route table
  routes/
    home.tsx                            # → /docs
    docs.tsx                            # sidebar (SQLite page tree) + locale switcher
    docs.index.tsx, docs.page.tsx       # doc pages: loader renders body+TOC from SQLite
    search.tsx                          # section-weighted FTS5 results
    edit.tsx                            # REAL ProseMirror visual editor (/edit/*)
    media.tsx                           # serves /media/* assets
    studio.tsx                          # mounts the Studio server (/_studio/*)
  lib/
    content.server.ts                   # server-only bridge to app/content (loaders)
    studio.server.ts                    # Studio server singleton
    client-db.ts                        # browser WASM SQLite loader (sql.js)
    styles.ts                           # inline CSS
  components/InstantSearch.tsx          # client-side WASM instant search (graceful fallback)
  content/                              # ◀ the content layer (was a separate package)
    cli.ts                              # index / search / tree / media / watch
    indexer.ts, parse.ts               # build: Markdown → MDAST + structure (fumadocs-core parsers)
    db.ts, sqlite-driver.ts            # SQLite (Bun / Node 22+ / better-sqlite3)
    search.ts                          # section-based weighted FTS5 (+ plain mirror for WASM)
    source.ts, render-react.tsx        # DynamicSource + MDAST→React (hast-util-to-jsx-runtime)
    schema/                            # Zod via Standard Schema → typed columns + indexes
    editor/                            # ProseMirror schema/view + MDAST⇄PMDoc converters
    git/                               # GitHub (Git Data API) + GitLab (batch) providers
    server/                            # Studio HTTP server: OAuth (state+PKCE), session, publish
    studio-ui/                         # Studio editor UI — clean-room port of nuxt/studio's look
                                       #   (Nuxt-UI design system, header tabs, review diffs, success)
    client-db/                         # browser WASM dump + client query API
    media.ts, i18n.ts, watcher.ts      # media library, locale parsing, chokidar dev-watcher
content/docs/                          # the markdown (en + .fr/.zh translations)
public/media/                          # committed media assets
scripts/                               # demo, benchmark, fixtures, client-asset builder
test/                                  # 17 test files
```

## Features (all wired into this one app)

- **Build-OOM fix**: Markdown → SQLite at build; SSR loaders render bodies lazily.
- **fumadocs-core parsers** reused directly (`frontmatter`, `remarkHeading`, `remarkStructure`).
- **MDX→React** via `hast-util-to-jsx-runtime` (the lib fumadocs-core uses), cached.
- **Search**: section-based weighted FTS5 (server) + **real sql.js WASM** client search.
- **Zod / Standard-Schema** collections → typed SQL columns, indexes, typed queries.
- **Studio** at `/_studio` — UI styled after **nuxt/studio** (clean-room: Nuxt-UI
  design system, Nuxt green `#00DC82`, light/dark, header tabs Content/Media + Review
  with draft-count badge, grouped Created/Updated/Deleted diff cards, commit-message
  header, success screen): visual + markdown + frontmatter editors, IndexedDB drafts,
  **real GitHub/GitLab OAuth** (state+PKCE), atomic publish + conflict detection, deploy-status.
- **Real ProseMirror editor** at `/edit/*` (transactions, history, keymaps).
- **Media library**: upload → base64 git commit; `/media/*`.
- **i18n**: `intro.fr.md` / `fr/intro.md`, per-locale resolution with fallback, `/:locale/docs/*`.
- **Dev watcher** (chokidar): `bun run watch` / `bun run dev:watch`.
- **SQLite driver**: Bun `bun:sqlite` → Node 22+ `node:sqlite` → `better-sqlite3`.

> Runs under **Bun** (`bun --bun react-router …`) so `bun:sqlite` is available.
> Production OAuth/publish setup: see **`DEPLOYMENT.md`**.

## How content flows

```
content/**.md ──build (bun run content)──▶ content.db (SQLite, FTS5, typed columns)
                                               │
   RR7 SSR loader (app/lib/content.server) ◀───┘   (page bodies never bundled)
        │
   docs/* pages ▪ search ▪ /edit ▪ /_studio Studio ──publish──▶ GitHub/GitLab commit ──▶ CI rebuild
```
