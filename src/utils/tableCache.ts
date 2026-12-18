export interface TableMetaCacheEntry {
  pks: string[];
  colMeta: { name: string; type: string }[];
}

/**
 * Builds a stable cache key for COUNT(*) results based on table name and active filters.
 * Key ordering of filter columns is normalized so identical filter sets share the same key.
 */
export function buildCountCacheKey(
  tableName: string,
  filters: Record<string, string>
): string {
  const normalizedEntries = Object.entries(filters)
    .filter(([, val]) => val.trim() !== "")
    .sort(([a], [b]) => a.localeCompare(b));

  return `${tableName}::${JSON.stringify(normalizedEntries)}`;
}
