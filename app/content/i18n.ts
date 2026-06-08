/**
 * i18n path parsing — mirrors fumadocs-core's i18n source layer.
 *
 * Two conventions (config.parser):
 *   - 'suffix': locale in the filename → `intro.fr.md`  (locale "fr", base "intro.md")
 *   - 'dir':    locale as the top dir  → `fr/intro.md`  (locale "fr", base "intro.md")
 *
 * The default locale uses the un-suffixed / un-prefixed path. The "base path"
 * (locale stripped) is what slugs are computed from, so the same page across
 * locales shares slugs.
 */
import type { I18nConfig } from "./config.ts";

export interface ParsedLocale {
    /** locale code, or null for the default locale */
    locale: string | null;
    /** path with the locale stripped, e.g. "guides/intro.md" */
    basePath: string;
}

export function parseLocale(relPath: string, config: I18nConfig): ParsedLocale {
    if (config.parser === "dir") {
        const [first, ...rest] = relPath.split("/");
        if (config.locales.includes(first) && first !== config.defaultLocale) {
            return { locale: first, basePath: rest.join("/") };
        }
        // default locale may be unprefixed OR prefixed with defaultLocale
        if (first === config.defaultLocale) {
            return { locale: null, basePath: rest.join("/") };
        }
        return { locale: null, basePath: relPath };
    }

    // suffix parser: name.<locale>.<ext>
    const m = relPath.match(/^(.*)\.([a-z]{2}(?:-[a-z]{2})?)(\.\w+)$/i);
    if (m) {
        const [, stem, loc, ext] = m;
        if (config.locales.includes(loc) && loc !== config.defaultLocale) {
            return { locale: loc, basePath: `${stem}${ext}` };
        }
    }
    return { locale: null, basePath: relPath };
}

/** Build a localized git/file path from a base path + locale (inverse of parse). */
export function localizePath(
    basePath: string,
    locale: string | null,
    config: I18nConfig,
): string {
    if (!locale || locale === config.defaultLocale) return basePath;
    if (config.parser === "dir") return `${locale}/${basePath}`;
    const dot = basePath.lastIndexOf(".");
    return dot === -1
        ? `${basePath}.${locale}`
        : `${basePath.slice(0, dot)}.${locale}${basePath.slice(dot)}`;
}

/** Normalize a requested locale to a known one (or the default). */
export function normalizeLocale(
    locale: string | undefined,
    config: I18nConfig,
): string {
    if (locale && config.locales.includes(locale)) return locale;
    return config.defaultLocale;
}
