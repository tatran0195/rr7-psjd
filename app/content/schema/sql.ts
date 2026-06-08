/**
 * Schema → SQL column derivation.
 *
 * Adapted from nuxt/content's `src/utils/collection.ts`
 * (`generateCollectionTableDefinition` / `describeProperty` / `sqlType`):
 * each schema property maps to a SQLite column type. We use this to derive
 * typed, indexable columns for promoted frontmatter fields, instead of keeping
 * everything in an opaque JSON blob.
 *
 * Zod 4 exposes `z.toJSONSchema`; we accept any object that can produce a
 * JSON-Schema-ish `{ properties }` (or pass one directly).
 */
import { z } from "zod";

import type { AnySchema } from "./standard.ts";

export type SqlType =
    | "TEXT"
    | "INTEGER"
    | "REAL"
    | "BOOLEAN"
    | "DATE"
    | "DATETIME"
    | "JSON";

export interface FieldDef {
    name: string;
    sqlType: SqlType;
    nullable: boolean;
    /** store as JSON string (arrays/objects) */
    json: boolean;
    default?: unknown;
}

interface JsonSchemaProp {
    type?: string | string[];
    format?: string;
    enum?: unknown[];
    default?: unknown;
    items?: unknown;
    properties?: Record<string, unknown>;
    anyOf?: unknown[];
    allOf?: unknown[];
}

/** Turn a Zod/Standard schema into a JSON-Schema object (best-effort). */
export function toJsonSchema(schema: AnySchema | object): {
    properties: Record<string, JsonSchemaProp>;
    required: string[];
} {
    // Zod 4 native
    try {
        // z.toJSONSchema accepts a Zod schema; ignore non-Zod gracefully
        const js = z.toJSONSchema(schema as never, {
            unrepresentable: "any",
        }) as any;
        const root = resolveRoot(js);
        return {
            properties: root.properties ?? {},
            required: root.required ?? [],
        };
    } catch {
        const js = schema as any;
        const root = resolveRoot(js);
        return {
            properties: root.properties ?? {},
            required: root.required ?? [],
        };
    }
}

function resolveRoot(js: any): JsonSchemaProp & { required?: string[] } {
    if (js?.$ref && js.definitions) {
        const key = String(js.$ref).split("/").pop()!;
        return js.definitions[key] ?? js;
    }
    return js ?? {};
}

function normalizeType(t: string | string[] | undefined): {
    type: string;
    nullable: boolean;
} {
    if (Array.isArray(t)) {
        const nullable = t.includes("null");
        const main = t.find((x) => x !== "null") ?? "string";
        return { type: main, nullable };
    }
    return { type: t ?? "string", nullable: false };
}

/** Map one JSON-Schema property to a SQL column definition. */
export function propertyToField(
    name: string,
    prop: JsonSchemaProp,
    required: boolean,
): FieldDef {
    const { type, nullable: typeNullable } = normalizeType(prop.type);
    const nullable = typeNullable || !required;

    // anyOf/allOf or object/array → store as JSON
    if (prop.anyOf || prop.allOf || type === "object" || type === "array") {
        return {
            name,
            sqlType: "JSON",
            nullable,
            json: true,
            default: prop.default,
        };
    }

    let sqlType: SqlType;
    switch (type) {
        case "integer":
            sqlType = "INTEGER";
            break;
        case "number":
            sqlType = "REAL";
            break;
        case "boolean":
            sqlType = "BOOLEAN";
            break;
        case "string":
            if (prop.format === "date") sqlType = "DATE";
            else if (prop.format === "date-time") sqlType = "DATETIME";
            else sqlType = "TEXT";
            break;
        default:
            sqlType = "TEXT";
    }
    return { name, sqlType, nullable, json: false, default: prop.default };
}

/** Derive the full field list for a schema. */
export function deriveFields(schema: AnySchema | object): FieldDef[] {
    const { properties, required } = toJsonSchema(schema);
    return Object.entries(properties).map(([name, prop]) =>
        propertyToField(name, prop as JsonSchemaProp, required.includes(name)),
    );
}

/** Coerce a validated value into its column storage representation. */
export function toColumnValue(
    field: FieldDef,
    value: unknown,
): string | number | null {
    if (value === undefined || value === null) return null;
    if (field.json) return JSON.stringify(value);
    switch (field.sqlType) {
        case "BOOLEAN":
            return value ? 1 : 0;
        case "INTEGER":
            return Math.trunc(Number(value));
        case "REAL":
            return Number(value);
        case "DATE":
        case "DATETIME":
            return String(value);
        default:
            return String(value);
    }
}
