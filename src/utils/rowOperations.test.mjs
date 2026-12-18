import assert from "node:assert/strict";
import test from "node:test";
import {
  quote,
  escapeLikePattern,
  buildFilterWhereClause,
  buildDeleteRowQuery,
  buildUpdateRowQuery,
  buildInsertRowPayload,
  buildUpdateRowSetPayload,
  buildColumnProjection,
  getColumnCastType,
} from "./rowOperations.ts";

test("quote properly escapes identifiers for PostgreSQL, MySQL, and SQLite", () => {
  assert.equal(quote("Users", "postgres"), '"Users"');
  assert.equal(quote('user"table', "postgres"), '"user""table"');
  assert.equal(quote('a""b', "postgres"), '"a""""b"');
  assert.equal(quote("users", "mysql"), "`users`");
  assert.equal(quote("user`table", "mysql"), "`user``table`");
  assert.equal(quote("users", "sqlite"), "`users`");
  assert.equal(quote("user`table", "sqlite"), "`user``table`");
});

test("escapeLikePattern escapes %, _, and ! while preserving backslashes and quotes (#22)", () => {
  assert.equal(escapeLikePattern("plain"), "plain");
  assert.equal(escapeLikePattern("50% off"), "50!% off");
  assert.equal(escapeLikePattern("first_name"), "first!_name");
  assert.equal(escapeLikePattern("hello!"), "hello!!");
  assert.equal(escapeLikePattern("100%_!test"), "100!%!_!!test");
  assert.equal(escapeLikePattern("C:\\Users\\O'Reilly"), "C:\\Users\\O'Reilly");
});

test("buildFilterWhereClause returns empty clause and params when no active filters exist (#22)", () => {
  assert.deepEqual(buildFilterWhereClause({}, "postgres"), {
    whereClause: "",
    params: [],
  });
  assert.deepEqual(buildFilterWhereClause({ name: "", notes: "   " }, "mysql"), {
    whereClause: "",
    params: [],
  });
});

test("buildFilterWhereClause uses $N bound params, ILIKE, and ESCAPE '!' for PostgreSQL (#22)", () => {
  const result = buildFilterWhereClause(
    {
      name: "50% off",
      path: "C:\\Users\\a_b",
      ignored: "   ",
      'col"quote': "O'Reilly! ' OR 1=1 --",
    },
    "postgres"
  );

  assert.equal(
    result.whereClause,
    ` WHERE CAST("name" AS TEXT) ILIKE $1 ESCAPE '!' AND CAST("path" AS TEXT) ILIKE $2 ESCAPE '!' AND CAST("col""quote" AS TEXT) ILIKE $3 ESCAPE '!'`
  );
  assert.deepEqual(result.params, [
    "%50!% off%",
    "%C:\\Users\\a!_b%",
    "%O'Reilly!! ' OR 1=1 --%",
  ]);
});

test("buildFilterWhereClause uses ? bound params, LIKE, and ESCAPE '!' for MySQL and SQLite (#22)", () => {
  const mysqlResult = buildFilterWhereClause(
    {
      path: "foo\\bar\\'",
      rate: "100%_!",
      "col`tick": "test",
    },
    "mysql"
  );

  assert.equal(
    mysqlResult.whereClause,
    " WHERE CAST(`path` AS CHAR) LIKE ? ESCAPE '!' AND CAST(`rate` AS CHAR) LIKE ? ESCAPE '!' AND CAST(`col``tick` AS CHAR) LIKE ? ESCAPE '!'"
  );
  assert.deepEqual(mysqlResult.params, [
    "%foo\\bar\\'%",
    "%100!%!_!!%",
    "%test%",
  ]);

  const sqliteResult = buildFilterWhereClause({ title: "a_b%c" }, "sqlite");
  assert.equal(
    sqliteResult.whereClause,
    " WHERE CAST(`title` AS CHAR) LIKE ? ESCAPE '!'"
  );
  assert.deepEqual(sqliteResult.params, ["%a!_b!%c%"]);
});

test("buildDeleteRowQuery generates standard DELETE when table has primary key", () => {
  const pgQuery = buildDeleteRowQuery("Users", "postgres", ['"id" = $1'], true);
  assert.equal(pgQuery, 'DELETE FROM "Users" WHERE "id" = $1');

  const myQuery = buildDeleteRowQuery("users", "mysql", ["`id` = ?"], true);
  assert.equal(myQuery, "DELETE FROM `users` WHERE `id` = ?");

  const sqliteQuery = buildDeleteRowQuery("users", "sqlite", ["`id` = ?"], true);
  assert.equal(sqliteQuery, "DELETE FROM `users` WHERE `id` = ?");
});

test("buildDeleteRowQuery limits to 1 row when table has no primary key (#18)", () => {
  // PostgreSQL: uses ctid subquery with LIMIT 1
  const pgQuery = buildDeleteRowQuery(
    "Users",
    "postgres",
    ['"name" = $1', '"email" = $2'],
    false
  );
  assert.equal(
    pgQuery,
    'DELETE FROM "Users" WHERE ctid = (SELECT ctid FROM "Users" WHERE "name" = $1 AND "email" = $2 LIMIT 1)'
  );

  // MySQL: appends LIMIT 1
  const myQuery = buildDeleteRowQuery(
    "users",
    "mysql",
    ["`name` = ?", "`email` = ?"],
    false
  );
  assert.equal(
    myQuery,
    "DELETE FROM `users` WHERE `name` = ? AND `email` = ? LIMIT 1"
  );

  // SQLite: uses rowid subquery with LIMIT 1
  const sqliteQuery = buildDeleteRowQuery(
    "users",
    "sqlite",
    ["`name` = ?", "`email` = ?"],
    false
  );
  assert.equal(
    sqliteQuery,
    "DELETE FROM `users` WHERE rowid = (SELECT rowid FROM `users` WHERE `name` = ? AND `email` = ? LIMIT 1)"
  );
});

test("buildUpdateRowQuery generates standard UPDATE when table has primary key", () => {
  const pgQuery = buildUpdateRowQuery(
    "Users",
    "postgres",
    ['"name" = $1'],
    ['"id" = $2'],
    true
  );
  assert.equal(pgQuery, 'UPDATE "Users" SET "name" = $1 WHERE "id" = $2');

  const myQuery = buildUpdateRowQuery(
    "users",
    "mysql",
    ["`name` = ?"],
    ["`id` = ?"],
    true
  );
  assert.equal(myQuery, "UPDATE `users` SET `name` = ? WHERE `id` = ?");
});

test("buildUpdateRowQuery limits to 1 row when table has no primary key (#18)", () => {
  // PostgreSQL: uses ctid subquery with LIMIT 1
  const pgQuery = buildUpdateRowQuery(
    "Users",
    "postgres",
    ['"name" = $1'],
    ['"name" = $2', '"email" = $3'],
    false
  );
  assert.equal(
    pgQuery,
    'UPDATE "Users" SET "name" = $1 WHERE ctid = (SELECT ctid FROM "Users" WHERE "name" = $2 AND "email" = $3 LIMIT 1)'
  );

  // MySQL: appends LIMIT 1
  const myQuery = buildUpdateRowQuery(
    "users",
    "mysql",
    ["`name` = ?"],
    ["`name` = ?", "`email` = ?"],
    false
  );
  assert.equal(
    myQuery,
    "UPDATE `users` SET `name` = ? WHERE `name` = ? AND `email` = ? LIMIT 1"
  );

  // SQLite: uses rowid subquery with LIMIT 1
  const sqliteQuery = buildUpdateRowQuery(
    "users",
    "sqlite",
    ["`name` = ?"],
    ["`name` = ?", "`email` = ?"],
    false
  );
  assert.equal(
    sqliteQuery,
    "UPDATE `users` SET `name` = ? WHERE rowid = (SELECT rowid FROM `users` WHERE `name` = ? AND `email` = ? LIMIT 1)"
  );
});

test("getColumnCastType returns TEXT for Postgres and CHAR for MySQL/SQLite (#15)", () => {
  assert.equal(getColumnCastType("postgres"), "TEXT");
  assert.equal(getColumnCastType("mysql"), "CHAR");
  assert.equal(getColumnCastType("sqlite"), "CHAR");
});

test("buildColumnProjection casts numeric/decimal/bytea as TEXT in PostgreSQL to avoid 1-char truncation (#15)", () => {
  assert.equal(
    buildColumnProjection("amount", "numeric", "postgres"),
    'CAST("amount" AS TEXT) AS "amount"'
  );
  assert.equal(
    buildColumnProjection("price", "decimal(10,2)", "postgres"),
    'CAST("price" AS TEXT) AS "price"'
  );
  assert.equal(
    buildColumnProjection("data", "bytea", "postgres"),
    'CAST("data" AS TEXT) AS "data"'
  );
  // Unaffected columns should not be cast
  assert.equal(buildColumnProjection("id", "integer", "postgres"), '"id"');
  assert.equal(buildColumnProjection("name", "varchar", "postgres"), '"name"');
});

test("buildColumnProjection casts decimal/blob/geometry as CHAR in MySQL and SQLite", () => {
  assert.equal(
    buildColumnProjection("amount", "decimal(10,2)", "mysql"),
    "CAST(`amount` AS CHAR) AS `amount`"
  );
  assert.equal(
    buildColumnProjection("data", "blob", "sqlite"),
    "CAST(`data` AS CHAR) AS `data`"
  );
  assert.equal(buildColumnProjection("id", "int", "mysql"), "`id`");
});

test("buildInsertRowPayload preserves numeric strings and big IDs without Number() coercion (#19)", () => {
  const payload = buildInsertRowPayload(
    ["zip", "big_id", "note", "empty_default"],
    {
      zip: "00123",
      big_id: "9007199254740993",
      note: "",
      empty_default: "",
    },
    {
      zip: false,
      big_id: false,
      note: true,
      empty_default: false,
    },
    "postgres"
  );

  assert.deepEqual(payload.activeCols, ['"zip"', '"big_id"', '"note"']);
  assert.deepEqual(payload.placeholders, ["$1", "$2", "NULL"]);
  assert.deepEqual(payload.params, ["00123", "9007199254740993"]);
});

test("buildUpdateRowSetPayload preserves numeric strings and allows setting empty strings (#19)", () => {
  const payload = buildUpdateRowSetPayload(
    ["zip", "big_id", "bio", "deleted_at"],
    {
      zip: "00123",
      big_id: "9007199254740993",
      bio: "",
      deleted_at: "",
    },
    {
      zip: false,
      big_id: false,
      bio: false,
      deleted_at: true,
    },
    "postgres"
  );

  assert.deepEqual(payload.setStatements, [
    '"zip" = $1',
    '"big_id" = $2',
    '"bio" = $3',
    '"deleted_at" = NULL',
  ]);
  assert.deepEqual(payload.params, ["00123", "9007199254740993", ""]);
});

