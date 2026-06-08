/**
 * OAuth security primitives — mirrors nuxt-studio's
 * `src/module/src/runtime/server/utils/auth.ts`:
 *
 *  - OAuth `state` (CSRF protection)
 *  - PKCE (RFC 7636) code_verifier + S256 code_challenge
 *  - random token generation, base64url encoding
 *
 * Uses Web Crypto (available in Bun & Node 20+), so no extra deps.
 */

export function getRandomBytes(size = 32): string {
    const bytes = new Uint8Array(size);
    crypto.getRandomValues(bytes);
    return encodeBase64Url(bytes);
}

export function encodeBase64Url(input: Uint8Array): string {
    let str = "";
    for (const b of input) str += String.fromCharCode(b);
    return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** PKCE: derive S256 code_challenge from a code_verifier. */
export async function generateCodeChallenge(
    codeVerifier: string,
): Promise<string> {
    const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(codeVerifier),
    );
    return encodeBase64Url(new Uint8Array(digest));
}

/** Constant-time-ish string compare to avoid trivial timing leaks on state. */
export function safeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++)
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}
