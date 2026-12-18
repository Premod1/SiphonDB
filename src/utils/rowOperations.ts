export const quote = (name: string, dbType: string): string => {
  if (dbType === "postgres") {
    return `"${name.replace(/"/g, '""')}"`;
  }
  return `\`${name.replace(/`/g, "``")}\``;
};

export const LIKE_ESCAPE_CHAR = "!";

/**
 * Escapes LIKE/ILIKE wildcard characters (`%`, `_`) and the escape character (`!`)
 * so filter input is matched literally when paired with `ESCAPE '!'`.
 * Using `!` instead of `\` avoids backslash-escaping issues across MySQL SQL modes
 * and PostgreSQL `standard_conforming_strings`.
 */
export const escapeLikePattern = (value: string): string => {
  return value.replace(/[!%_]/g, (ch) => `${LIKE_ESCAPE_CHAR}${ch}`);
};

export interface FilterWhereClause {
  whereClause: string;
  params: string[];
}

/**
 * Builds a parameterized WHERE clause for column filters using bound parameters
 * and escaped LIKE/ILIKE wildcards (#22).
 */
export const buildFilterWhereClause = (
  filters: Record<string, string>,
  dbType: string
): FilterWhereClause => {
  const clauses: string[] = [];
  const params: string[] = [];

  for (const [col, val] of Object.entries(filters)) {
    if (!val.trim()) continue;

    const quotedCol = quote(col, dbType);
    params.push(`%${escapeLikePattern(val)}%`);

    if (dbType === "postgres") {
      clauses.push(
        `CAST(${quotedCol} AS TEXT) ILIKE $${params.length} ESCAPE '${LIKE_ESCAPE_CHAR}'`
      );
    } else {
      // mysql / sqlite
      clauses.push(
        `CAST(${quotedCol} AS CHAR) LIKE ? ESCAPE '${LIKE_ESCAPE_CHAR}'`
      );
    }
  }

  return {
    whereClause: clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "",
    params,
  };
};

export const getColumnCastType = (dbType: string): string => {
  // In PostgreSQL, CHAR means char(1) which truncates numbers/strings to 1 char.
  // Use TEXT for PostgreSQL (#15).
  return dbType === "postgres" ? "TEXT" : "CHAR";
};

export const buildColumnProjection = (
  colName: string,
  colType: string,
  dbType: string
): string => {
  const type = colType.toLowerCase();
  const needsCast =
    type.includes("decimal") ||
    type.includes("numeric") ||
    type.includes("binary") ||
    type.includes("bytea") ||
    type.includes("blob") ||
    type.includes("bit") ||
    type.includes("geometry");

  const quotedCol = quote(colName, dbType);
  if (needsCast) {
    const castType = getColumnCastType(dbType);
    return `CAST(${quotedCol} AS ${castType}) AS ${quotedCol}`;
  }
  return quotedCol;
};

export const buildDeleteRowQuery = (
  tableName: string,
  dbType: string,
  conditions: string[],
  hasPrimaryKey: boolean
): string => {
  const quotedTable = quote(tableName, dbType);
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  if (hasPrimaryKey || !whereClause) {
    return `DELETE FROM ${quotedTable} ${whereClause}`.trim();
  }

  // When no primary key exists, limit to 1 row to prevent deleting identical/duplicate rows (#18)
  if (dbType === "postgres") {
    return `DELETE FROM ${quotedTable} WHERE ctid = (SELECT ctid FROM ${quotedTable} ${whereClause} LIMIT 1)`;
  } else if (dbType === "mysql") {
    return `DELETE FROM ${quotedTable} ${whereClause} LIMIT 1`;
  } else {
    // sqlite
    return `DELETE FROM ${quotedTable} WHERE rowid = (SELECT rowid FROM ${quotedTable} ${whereClause} LIMIT 1)`;
  }
};

export interface InsertRowPayload {
  activeCols: string[];
  placeholders: string[];
  params: string[];
}

/**
 * Builds INSERT columns, placeholders, and bound string parameters from row editor state.
 * Preserves numeric strings (e.g. "00123", >2^53 IDs) as strings without Number() coercion (#19).
 */
export const buildInsertRowPayload = (
  columns: string[],
  rowEditorData: Record<string, string>,
  rowEditorNulls: Record<string, boolean>,
  dbType: string
): InsertRowPayload => {
  const activeCols: string[] = [];
  const placeholders: string[] = [];
  const params: string[] = [];

  columns.forEach((col) => {
    const isNull = rowEditorNulls[col];
    const val = rowEditorData[col];

    if (isNull) {
      activeCols.push(quote(col, dbType));
      placeholders.push("NULL");
    } else if (val !== undefined && val !== "") {
      activeCols.push(quote(col, dbType));
      const placeholder = dbType === "postgres" ? `$${params.length + 1}` : "?";
      placeholders.push(placeholder);
      params.push(val);
    }
  });

  return { activeCols, placeholders, params };
};

export interface UpdateRowSetPayload {
  setStatements: string[];
  params: string[];
}

/**
 * Builds UPDATE SET clauses and bound string parameters from row editor state.
 * Preserves numeric strings without Number() coercion and treats "" as a real value (#19).
 */
export const buildUpdateRowSetPayload = (
  columns: string[],
  rowEditorData: Record<string, string>,
  rowEditorNulls: Record<string, boolean>,
  dbType: string
): UpdateRowSetPayload => {
  const setStatements: string[] = [];
  const params: string[] = [];

  columns.forEach((col) => {
    const isNull = rowEditorNulls[col];
    const val = rowEditorData[col];

    if (isNull) {
      setStatements.push(`${quote(col, dbType)} = NULL`);
    } else if (val !== undefined) {
      const placeholder = dbType === "postgres" ? `$${params.length + 1}` : "?";
      setStatements.push(`${quote(col, dbType)} = ${placeholder}`);
      params.push(val);
    }
  });

  return { setStatements, params };
};

export const buildUpdateRowQuery = (
  tableName: string,
  dbType: string,
  setStatements: string[],
  whereConditions: string[],
  hasPrimaryKey: boolean
): string => {
  const quotedTable = quote(tableName, dbType);
  const setClause = setStatements.join(", ");
  const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(" AND ")}` : "";

  if (hasPrimaryKey || !whereClause) {
    return `UPDATE ${quotedTable} SET ${setClause} ${whereClause}`.trim();
  }

  // When no primary key exists, limit to 1 row to prevent mutating duplicate rows (#18)
  if (dbType === "postgres") {
    return `UPDATE ${quotedTable} SET ${setClause} WHERE ctid = (SELECT ctid FROM ${quotedTable} ${whereClause} LIMIT 1)`;
  } else if (dbType === "mysql") {
    return `UPDATE ${quotedTable} SET ${setClause} ${whereClause} LIMIT 1`;
  } else {
    // sqlite
    return `UPDATE ${quotedTable} SET ${setClause} WHERE rowid = (SELECT rowid FROM ${quotedTable} ${whereClause} LIMIT 1)`;
  }
};
