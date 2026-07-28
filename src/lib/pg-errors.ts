// Drizzle wraps driver errors (DrizzleQueryError with the pg error as cause),
// so walk the cause chain for the SQLSTATE code and constraint name.
function unwrap(e: unknown): { code?: string; constraint?: string } | undefined {
  let cur: unknown = e;
  for (let i = 0; i < 5 && cur && typeof cur === "object"; i++) {
    const err = cur as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof err.code === "string") {
      return {
        code: err.code,
        constraint: typeof err.constraint === "string" ? err.constraint : undefined,
      };
    }
    cur = err.cause;
  }
  return undefined;
}

export function pgCode(e: unknown): string | undefined {
  return unwrap(e)?.code;
}

export function pgConstraint(e: unknown): string | undefined {
  return unwrap(e)?.constraint;
}

export function isSerializationFailure(e: unknown): boolean {
  const code = pgCode(e);
  return code === "40001" || code === "40P01";
}

export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  if (pgCode(e) !== "23505") return false;
  return constraint === undefined || pgConstraint(e) === constraint;
}
