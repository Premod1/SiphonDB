import test from "node:test";
import assert from "node:assert/strict";
import { computeVirtualWindow } from "./virtualWindow.ts";

test("computeVirtualWindow handles empty datasets (#10)", () => {
  assert.deepEqual(computeVirtualWindow(0, 0, 400, 36, 10), {
    startIndex: 0,
    endIndex: 0,
    topPadding: 0,
    bottomPadding: 0,
  });
});

test("computeVirtualWindow caps rendered rows on 100k dataset and computes spacer heights (#10)", () => {
  const win = computeVirtualWindow(100_000, 36_000, 360, 36, 10);
  // scrollTop 36_000 / 36 = row 1000; visible 10 rows; overscan 10 -> [990, 1020)
  assert.equal(win.startIndex, 990);
  assert.equal(win.endIndex, 1020);
  assert.equal(win.endIndex - win.startIndex, 30);
  assert.equal(win.topPadding, 990 * 36);
  assert.equal(win.bottomPadding, (100_000 - 1020) * 36);
});

test("computeVirtualWindow clamps at start and end boundaries (#10)", () => {
  const top = computeVirtualWindow(50, 0, 360, 36, 5);
  assert.equal(top.startIndex, 0);
  assert.equal(top.endIndex, 15);
  assert.equal(top.topPadding, 0);

  const bottom = computeVirtualWindow(50, 50 * 36, 360, 36, 5);
  assert.equal(bottom.endIndex, 50);
  assert.equal(bottom.bottomPadding, 0);
});
