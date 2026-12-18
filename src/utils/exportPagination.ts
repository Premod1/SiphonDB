import { quote } from "./rowOperations.ts";

export const EXPORT_BATCH_SIZE = 5000;

export interface ExportBatchQuery {
  query: string;
  params: any[];
  usedKeyset: boolean;
}

/**
 * Builds a deterministic, paginated SELECT query for table export (#13, #24).
 *
 * - When primary keys are available (and no cursor value is null), uses O(1) keyset
 *   pagination (`WHERE pk > ?` or tuple comparison `WHERE (k1, k2) > (?, ?)`) ordered
 *   by the primary key columns.
 * - When no primary keys exist (or a cursor value is null), falls back to deterministic
 *   `ORDER BY <all columns>` with `LIMIT/OFFSET` so rows are never duplicated or skipped.
 */
export function buildExportBatchQuery(options: {
  tableName: string;
  selectFields: string;
  dbType: string;
  primaryKeys: string[];
  allColumns: string[];
  batchSize?: number;
  offset: number;
  lastCursor: any[] | null;
}): ExportBatchQuery {
  const {
    tableName,
    selectFields,
    dbType,
    primaryKeys,
    allColumns,
    batchSize = EXPORT_BATCH_SIZE,
    offset,
    lastCursor,
  } = options;

  const quotedTable = quote(tableName, dbType);
  const canUseKeyset =
    primaryKeys.length > 0 &&
    (lastCursor === null || lastCursor.every((v) => v !== null && v !== undefined));

  if (canUseKeyset) {
    const quotedPks = primaryKeys.map((pk) => quote(pk, dbType));
    const orderBy = quotedPks.map((q) => `${q} ASC`).join(", ");

    if (!lastCursor) {
      return {
        query: `SELECT ${selectFields} FROM ${quotedTable} ORDER BY ${orderBy} LIMIT ${batchSize}`,
        params: [],
        usedKeyset: true,
      };
    }

    const placeholders = lastCursor.map((_, idx) =>
      dbType === "postgres" ? `$${idx + 1}` : "?"
    );

    const whereClause =
      quotedPks.length === 1
        ? `${quotedPks[0]} > ${placeholders[0]}`
        : `(${quotedPks.join(", ")}) > (${placeholders.join(", ")})`;

    return {
      query: `SELECT ${selectFields} FROM ${quotedTable} WHERE ${whereClause} ORDER BY ${orderBy} LIMIT ${batchSize}`,
      params: lastCursor,
      usedKeyset: true,
    };
  }

  // Fallback for tables without a primary key: deterministic ORDER BY + OFFSET (#24)
  const fallbackOrderCols =
    primaryKeys.length > 0 ? primaryKeys : allColumns;
  const orderClause =
    fallbackOrderCols.length > 0
      ? ` ORDER BY ${fallbackOrderCols.map((col) => `${quote(col, dbType)} ASC`).join(", ")}`
      : "";

  return {
    query: `SELECT ${selectFields} FROM ${quotedTable}${orderClause} LIMIT ${batchSize} OFFSET ${offset}`,
    params: [],
    usedKeyset: false,
  };
}
