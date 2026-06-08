/**
 * Standard Schema validation — vendor-agnostic.
 *
 * Both Fumadocs and nuxt/content validate frontmatter through the
 * Standard Schema spec (`~standard`), so any validator (Zod 3.24+, Valibot,
 * ArkType, …) works. This wraps that contract.
 *
 * Ref: github.com/standard-schema/standard-schema
 *      fumadocs `@fumadocs/local-md` storage.ts (`schema['~standard'].validate`)
 */
import type { StandardSchemaV1 } from "@standard-schema/spec";

export type AnySchema = StandardSchemaV1;

export class SchemaValidationError extends Error {
    constructor(
        public file: string,
        public issues: ReadonlyArray<{ path?: unknown; message: string }>,
    ) {
        super(
            `Schema validation failed for "${file}":\n` +
                issues
                    .map((i) =>
                        i.path
                            ? `  • ${formatPath(i.path)}: ${i.message}`
                            : `  • ${i.message}`,
                    )
                    .join("\n"),
        );
        this.name = "SchemaValidationError";
    }
}

function formatPath(path: unknown): string {
    if (Array.isArray(path)) {
        return path
            .map((seg: any) =>
                typeof seg === "object" && seg && "key" in seg ? seg.key : seg,
            )
            .join(".");
    }
    return String(path);
}

/**
 * Validate a value against a Standard Schema. Returns the parsed/coerced output
 * or throws SchemaValidationError. Synchronous (we don't allow async schemas).
 */
export function validate<T extends AnySchema>(
    schema: T,
    value: unknown,
    file = "unknown",
): StandardSchemaV1.InferOutput<T> {
    const result = schema["~standard"].validate(value);
    if (result instanceof Promise) {
        throw new Error(
            "Async schema validation is not supported in the build indexer.",
        );
    }
    if (result.issues) {
        throw new SchemaValidationError(
            file,
            result.issues.map((i) => ({ path: i.path, message: i.message })),
        );
    }
    return result.value as StandardSchemaV1.InferOutput<T>;
}

export function isStandardSchema(v: unknown): v is AnySchema {
    return !!v && typeof v === "object" && "~standard" in (v as object);
}
