import test from "node:test";
import assert from "node:assert/strict";
import { allocate, examples, supply } from "../src/allocation.mts";

test("preset allocations include unsold inventory and indivisible units", () => {
  const expect = [
    [600, 1200, 1200],
    [500, 200, 400],
    [1000, 1000, 1000],
    [999, 1000, 1000],
  ];
  assert.deepEqual(
    examples.map((bids) => allocate(bids).orders.map((x) => x.allocation)),
    expect,
  );
  assert.deepEqual(
    examples.map((bids) => allocate(bids).unissued),
    [0, 1900, 0, 1],
  );
});
test("the calculator rejects non-integers, invalid counts and out-of-range inputs", () => {
  for (const bids of [
    [1, 2],
    [1, 2, 3, 4],
    [0, 1, 2],
    [3001, 3, 3],
    [1, -5, 2],
    [1, 1, 2.2],
    [NaN, 3, 3],
  ])
    assert.throws(() => allocate(bids));
});
test("every possible third bid against the default peers balances the receipt", () => {
  for (let bid = 1; bid <= supply; bid++) {
    const allocation = Math.min(bid, 1200);
    assert.deepEqual(allocate([600, 2400, bid]).orders[2], {
      bid,
      allocation,
      refund: bid - allocation,
      credits: supply - allocation,
    });
  }
});
test("ordered combinations across the rounding boundaries match the contract formula", () => {
  const values = [
    1, 2, 3, 500, 599, 600, 998, 999, 1000, 1001, 1002, 1199, 1200, 1201, 1499,
    1500, 1501, 1799, 1800, 2399, 2400, 2999, 3000,
  ];
  for (const a of values)
    for (const b of values)
      for (const c of values) {
        const bids = [a, b, c];
        const [small, middle] = [...bids].sort((x, y) => x - y);
        const left = supply - Math.min(small, 1000);
        const cap = Math.max(
          Math.floor(left / 2),
          left - Math.min(middle, left),
        );
        const { orders, unissued, total, demand } = allocate(bids);
        assert.equal(total + unissued, supply);
        assert.ok(
          unissued >= 0 &&
            (demand <= supply ? unissued === supply - demand : unissued <= 1),
        );
        for (const [i, row] of orders.entries()) {
          assert.equal(row.allocation, Math.min(bids[i], cap));
          assert.equal(row.allocation + row.refund, row.bid);
          assert.equal(row.allocation + row.credits, supply);
        }
      }
});
