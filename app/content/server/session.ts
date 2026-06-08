/**
 * Encrypted cookie session — the Bun equivalent of nuxt-studio's h3 `useSession`
 * (`server/utils/session.ts`). Session data is AES-GCM encrypted with a key
 * derived from a secret password (like h3/iron-session), stored in an httpOnly
 * cookie. Mirrors the cookie names and the `studio-session-check` client hint.
 *
 * Cookies used:
 *  - `studio-session`        httpOnly, encrypted session payload
 *  - `studio-session-check`  readable flag the client uses to know it's logged in
 *  - `studio-oauth-state`    httpOnly, OAuth CSRF state (15 min)
 *  - `studio-oauth-pkce`     httpOnly, PKCE code_verifier (15 min)
 */
import { encodeBase64Url } from "./crypto.ts";

export interface StudioUser {
    name: string;
    email: string;
    provider: "github" | "gitlab" | null;
    avatar?: string;
    /** OAuth access token captured at login (used for Git operations) */
    accessToken?: string;
}

export interface SessionData {
    user?: StudioUser;
}

const SESSION_COOKIE = "studio-session";
const CHECK_COOKIE = "studio-session-check";

// ---- tiny cookie helpers (no deps) ----

export function parseCookies(header: string | null): Record<string, string> {
    const out: Record<string, string> = {};
    if (!header) return out;
    for (const part of header.split(";")) {
        const i = part.indexOf("=");
        if (i === -1) continue;
        const k = part.slice(0, i).trim();
        const v = part.slice(i + 1).trim();
        if (k) out[k] = decodeURIComponent(v);
    }
    return out;
}

export interface CookieOptions {
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: "lax" | "strict" | "none";
    path?: string;
    maxAge?: number;
}

export function serializeCookie(
    name: string,
    value: string,
    opts: CookieOptions = {},
): string {
    const parts = [`${name}=${encodeURIComponent(value)}`];
    parts.push(`Path=${opts.path ?? "/"}`);
    if (opts.httpOnly) parts.push("HttpOnly");
    if (opts.secure) parts.push("Secure");
    parts.push(`SameSite=${opts.sameSite ?? "Lax"}`);
    if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
    return parts.join("; ");
}

export function deleteCookie(name: string, path = "/"): string {
    return `${name}=; Path=${path}; Max-Age=0`;
}

// ---- AES-GCM encryption (key derived from the session secret) ----

async function deriveKey(secret: string): Promise<CryptoKey> {
    const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(secret),
    );
    return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
        "encrypt",
        "decrypt",
    ]);
}

export async function sealSession(
    data: SessionData,
    secret: string,
): Promise<string> {
    const key = await deriveKey(secret);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plaintext = new TextEncoder().encode(JSON.stringify(data));
    const cipher = new Uint8Array(
        await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext),
    );
    const combined = new Uint8Array(iv.length + cipher.length);
    combined.set(iv, 0);
    combined.set(cipher, iv.length);
    return encodeBase64Url(combined);
}

export async function unsealSession(
    token: string,
    secret: string,
): Promise<SessionData | null> {
    try {
        const combined = base64UrlToBytes(token);
        const iv = combined.slice(0, 12);
        const cipher = combined.slice(12);
        const key = await deriveKey(secret);
        const plaintext = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv },
            key,
            cipher,
        );
        return JSON.parse(new TextDecoder().decode(plaintext)) as SessionData;
    } catch {
        return null;
    }
}

function base64UrlToBytes(input: string): Uint8Array {
    const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

// ---- high-level session ops over Request/Response headers ----

export async function getSession(
    req: Request,
    secret: string,
): Promise<SessionData> {
    const cookies = parseCookies(req.headers.get("cookie"));
    const raw = cookies[SESSION_COOKIE];
    if (!raw) return {};
    return (await unsealSession(raw, secret)) ?? {};
}

export async function commitSession(
    headers: Headers,
    data: SessionData,
    secret: string,
    secure: boolean,
): Promise<void> {
    const sealed = await sealSession(data, secret);
    headers.append(
        "set-cookie",
        serializeCookie(SESSION_COOKIE, sealed, {
            httpOnly: true,
            secure,
            sameSite: "lax",
        }),
    );
    headers.append(
        "set-cookie",
        serializeCookie(CHECK_COOKIE, "true", {
            httpOnly: false,
            secure,
            sameSite: "lax",
        }),
    );
}

export function clearSession(headers: Headers): void {
    headers.append("set-cookie", deleteCookie(SESSION_COOKIE));
    headers.append("set-cookie", deleteCookie(CHECK_COOKIE));
}
