import test from "node:test";
import assert from "node:assert/strict";
import { buildExportBatchQuery, EXPORT_BATCH_SIZE } from "./exportPagination.ts";

test("buildExportBatchQuery uses keyset pagination on single primary key (#13, #24)", () => {
  const first = buildExportBatchQuery({
    tableName: "Users",
    selectFields: '"id", "name"',
    dbType: "postgres",
    primaryKeys: ["id"],
    allColumns: ["id", "name"],
    offset: 0,
    lastCursor: null,
  });

  assert.equal(first.usedKeyset, true);
  assert.equal(
    first.query,
    `SELECT "id", "name" FROM "Users" ORDER BY "id" ASC LIMIT ${EXPORT_BATCH_SIZE}`
  );
  assert.deepEqual(first.params, []);

  const second = buildExportBatchQuery({
    tableName: "Users",
    selectFields: '"id", "name"',
    dbType: "postgres",
    primaryKeys: ["id"],
    allColumns: ["id", "name"],
    offset: EXPORT_BATCH_SIZE,
    lastCursor: [5000],
  });

  assert.equal(second.usedKeyset, true);
  assert.equal(
    second.query,
    `SELECT "id", "name" FROM "Users" WHERE "id" > $1 ORDER BY "id" ASC LIMIT ${EXPORT_BATCH_SIZE}`
  );
  assert.deepEqual(second.params, [5000]);
});

test("buildExportBatchQuery uses tuple keyset pagination on composite PK (#13, #24)", () => {
  const batch = buildExportBatchQuery({
    tableName: "order_items",
    selectFields: "`order_id`, `item_id`, `qty`",
    dbType: "mysql",
    primaryKeys: ["order_id", "item_id"],
    allColumns: ["order_id", "item_id", "qty"],
    batchSize: 2000,
    offset: 2000,
    lastCursor: [10, 42],
  });

  assert.equal(batch.usedKeyset, true);
  assert.equal(
    batch.query,
    "SELECT `order_id`, `item_id`, `qty` FROM `order_items` WHERE (`order_id`, `item_id`) > (?, ?) ORDER BY `order_id` ASC, `item_id` ASC LIMIT 2000"
  );
  assert.deepEqual(batch.params, [10, 42]);
});

test("buildExportBatchQuery falls back to deterministic ORDER BY + OFFSET when table has no PK (#24)", () => {
  const batch = buildExportBatchQuery({
    tableName: "logs",
    selectFields: '"ts", "msg"',
    dbType: "postgres",
    primaryKeys: [],
    allColumns: ["ts", "msg"],
    batchSize: 1000,
    offset: 2000,
    lastCursor: null,
  });

  assert.equal(batch.usedKeyset, false);
  assert.equal(
    batch.query,
    'SELECT "ts", "msg" FROM "logs" ORDER BY "ts" ASC, "msg" ASC LIMIT 1000 OFFSET 2000'
  );
  assert.deepEqual(batch.params, []);
});
