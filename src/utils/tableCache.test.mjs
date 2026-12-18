import test from "node:test";
import assert from "node:assert/strict";
import { buildCountCacheKey } from "./tableCache.ts";

test("buildCountCacheKey ignores empty/whitespace filters and normalizes key order (#8)", () => {
  const keyA = buildCountCacheKey("users", { email: "foo", name: "bar", empty: "   " });
  const keyB = buildCountCacheKey("users", { name: "bar", email: "foo" });
  const keyDifferentTable = buildCountCacheKey("orders", { email: "foo", name: "bar" });
  const keyDifferentValue = buildCountCacheKey("users", { email: "baz", name: "bar" });

  assert.equal(keyA, keyB);
  assert.notEqual(keyA, keyDifferentTable);
  assert.notEqual(keyA, keyDifferentValue);
});
