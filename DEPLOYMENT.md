# Deploying the Studio (GitHub / GitLab OAuth) — production walkthrough

This guide takes the prototype from "dev mode (auth bypassed)" to a real,
authenticated, publish-to-git deployment, for both **GitHub** and **GitLab**
(incl. self-hosted / Enterprise). It mirrors nuxt-studio's auth model:

- **Auth provider** = how editors log in (GitHub/GitLab OAuth, or Google/Custom + PAT).
- **Git provider** = where commits go (GitHub Git Data API / GitLab batch commits).
- With GitHub/GitLab **OAuth**, the login token is **reused for git** — no PAT needed.

> Requirement: the Studio routes need a **server** (SSR). The React Router v7 app
> (`react-router-app/`) provides this; deploy it to any Node/Bun host. A purely
> static deploy can't run the OAuth callback or commit.

---

## 0. Generate a session secret

The session cookie is AES-GCM encrypted. Use a long random secret:

```bash
openssl rand -base64 48        # or: bun -e "console.log(crypto.randomUUID()+crypto.randomUUID())"
```

Set it as `STUDIO_SESSION_SECRET` (and `STUDIO_SECURE_COOKIES=1` behind HTTPS).

---

## 1A. GitHub OAuth App

1. **Create the OAuth App**
   GitHub → *Settings → Developer settings → OAuth Apps → New OAuth App*
   (org-owned: *Org → Settings → Developer settings*). For GitHub Enterprise use
   `https://<your-host>/settings/developers`.
   - **Application name**: e.g. `Acme Docs Studio`
   - **Homepage URL**: `https://docs.acme.com`
   - **Authorization callback URL**: `https://docs.acme.com/_studio/api/auth/callback`
     (must match exactly; the route is `<STUDIO_ROUTE>/api/auth/callback`).

2. **Copy credentials** → set env:
   ```bash
   STUDIO_GIT_PROVIDER=github
   STUDIO_GIT_OWNER=acme
   STUDIO_GIT_REPO=docs
   STUDIO_GIT_BRANCH=main
   STUDIO_GITHUB_CLIENT_ID=Iv1.xxxxxxxx
   STUDIO_GITHUB_CLIENT_SECRET=xxxxxxxxxxxxxxxx
   STUDIO_GIT_PRIVATE=true          # → scope "repo" (private). false → "public_repo"
   STUDIO_SESSION_SECRET=<from step 0>
   STUDIO_SECURE_COOKIES=1
   STUDIO_DEV=0                      # IMPORTANT: turn dev mode OFF
   ```
   Scopes requested: `repo read:user user:email` (private) or `public_repo …`.

3. **GitHub Enterprise**: also set
   `STUDIO_GITHUB_INSTANCE_URL=https://github.mycorp.com`
   (the provider auto-rewrites the API base to `/api/v3` and OAuth URLs).

Login flow then: `/_studio` → "Sign in with GitHub" → OAuth (state CSRF) →
callback exchanges code → user + token stored in the encrypted session → commits
use that token (attributed to the editor; a Studio co-author trailer is added).

---

## 1B. GitLab OAuth Application

1. **Create the Application**
   GitLab → *User Settings → Applications* (or *Group → Settings → Applications*).
   - **Redirect URI**: `https://docs.acme.com/_studio/api/auth/callback`
   - **Scopes**: `api` (read+write) — or `read_api` if `STUDIO_GIT_PRIVATE=false`.
   - **Confidential**: yes (server-side secret). PKCE (S256) is used regardless.

2. **Copy credentials** → set env:
   ```bash
   STUDIO_GIT_PROVIDER=gitlab
   STUDIO_GIT_OWNER=acme-group        # user or group (nested groups OK)
   STUDIO_GIT_REPO=docs
   STUDIO_GIT_BRANCH=main
   STUDIO_GITLAB_APPLICATION_ID=xxxxxxxx
   STUDIO_GITLAB_APPLICATION_SECRET=xxxxxxxx
   STUDIO_GIT_PRIVATE=true
   STUDIO_SESSION_SECRET=<from step 0>
   STUDIO_SECURE_COOKIES=1
   STUDIO_DEV=0
   ```

3. **Self-hosted GitLab**: set
   `STUDIO_GITLAB_INSTANCE_URL=https://gitlab.mycorp.com`
   (drives both the OAuth endpoints and the `/api/v4` commit API).

---

## 2. (Alternative) Google / Custom auth + PAT

If editors log in another way (Google OAuth, SSO, password), there's no git token
from login, so provide a **Personal Access Token** with repo write access:

```bash
# GitHub: fine-grained PAT, Contents: Read & write on the repo
STUDIO_GITHUB_TOKEN=github_pat_xxx
# GitLab: PAT with scope `api`
STUDIO_GITLAB_TOKEN=glpat-xxx
```

Token precedence (see `src/git/index.ts` `resolveToken`): **session OAuth token →
env PAT**. With a PAT, commits are attributed to the PAT owner with the acting
user added as a `Co-authored-by:` trailer (matches nuxt-studio).

---

## 3. Repository auto-detection (zero-config on CI hosts)

On **Vercel / Netlify / GitHub Actions / GitLab CI**, `provider/owner/repo/branch`
are auto-detected from platform env (see `autoDetectRepository` in `src/studio.ts`);
manually set `STUDIO_GIT_*` always wins. On Vercel, enable
*Settings → Environment Variables → Automatically expose System Environment Variables*.

---

## 4. Deploy the app

```bash
cd react-router-app
bun install
bun run build           # builds content.db + RR7 client/server bundles
NODE_ENV=production bun run start   # serves SSR app incl. /_studio
```

Behind a reverse proxy, terminate TLS and forward to the app port; keep
`STUDIO_SECURE_COOKIES=1`. The content database is rebuilt by CI on each push
(the publish flow commits markdown → CI runs `bun run content` → new `content.db`).

### The publish → deploy loop (nuxt-studio-style)

1. Editor edits in `/_studio`; drafts live in **IndexedDB**.
2. **Publish** → `POST /_studio/api/publish` → one atomic commit via the git
   provider API (GitHub Git Data API / GitLab batch commits), with conflict
   detection (409 if the remote changed since the draft's base).
3. CI rebuilds `content.db` and redeploys.
4. `/_studio/api/deploy-status` reports `pending` until the new DB is live.

### Media

Editors upload images in the Studio **Media** modal. Uploads are written to
`STUDIO_MEDIA_DIR` (default `public/media`), indexed, and added as **base64
drafts**; on publish they commit to git under `STUDIO_PUBLIC_DIR` via the
provider's base64 path (GitHub blob / GitLab `encoding:base64`). The site serves
them from `STUDIO_MEDIA_BASE_URL` (default `/media/*`). Insert one into a doc by
clicking its thumbnail to copy the markdown `![alt](/media/...)`.

---

## 5. Production checklist

- [ ] `STUDIO_DEV=0` (auth enforced — `requireStudioAuth` blocks content/publish without a session).
- [ ] `STUDIO_SESSION_SECRET` set to a long random value (not the dev default).
- [ ] `STUDIO_SECURE_COOKIES=1` and served over HTTPS.
- [ ] OAuth **callback URL** matches `https://<host><STUDIO_ROUTE>/api/auth/callback` exactly.
- [ ] OAuth scopes allow repo **write** (`repo`/`api`), or a PAT is provided.
- [ ] CI runs `bun run content` (or `bun run build`) on push to rebuild `content.db`.
- [ ] Restrict who can edit via repo collaborator / org / group membership (the
      OAuth token must have write access for publish to succeed).

---

## 6. Security notes (implemented)

- **OAuth `state`** cookie (CSRF) on every login; callback rejects mismatches (400).
- **PKCE (S256)** for GitLab; `state` for GitHub OAuth Apps.
- Session cookie is **httpOnly + AES-GCM encrypted**, `SameSite=Lax`, `Secure` on HTTPS.
- The access token is **never sent to the client** (`/api/auth/session` strips it).
- Single-use `studio-oauth-state` / `studio-oauth-pkce` cookies (15 min TTL).
