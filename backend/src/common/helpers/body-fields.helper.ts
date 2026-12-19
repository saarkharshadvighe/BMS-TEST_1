/**
 * Request bodies typed `any` bypass ValidationPipe's whitelist, so spreading them into an
 * entity would let a caller set any column (id, audit fields, status, foreign scope ids).
 * These helpers keep only the fields a caller may legitimately supply.
 */

/** Columns that only the server sets on every BaseAuditEntity. */
export const SYSTEM_FIELDS = [
  'id',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'createdBy',
  'updatedBy',
] as const;

/** Copies only the listed keys that are present in `body`. */
export function pickFields<T extends string>(
  body: unknown,
  allowed: readonly T[],
): Partial<Record<T, any>> {
  const out: Partial<Record<T, any>> = {};
  if (!body || typeof body !== 'object') return out;
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      out[key] = (body as Record<string, unknown>)[key];
    }
  }
  return out;
}

/** Copies `body` without server-owned columns and any extra keys listed. */
export function omitFields(body: unknown, extra: readonly string[] = []): Record<string, any> {
  if (!body || typeof body !== 'object') return {};
  const blocked = new Set<string>([...SYSTEM_FIELDS, ...extra]);
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    if (!blocked.has(key)) out[key] = value;
  }
  return out;
}
