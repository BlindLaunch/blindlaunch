import {
  enumerateFills,
  exampleName,
  sealedBounds,
  pair,
  splitAt,
  targets,
} from "../src/fillRange.mts";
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
test("sealed demo bounds use no peer data and both limits are attainable", () => {
  for (const invalid of [0, -1, 3001, NaN, 1.1, "1000"])
    assert.throws(() => sealedBounds(invalid));
  for (let bid = 1; bid <= supply; bid++) {
    const { low, high } = sealedBounds(bid);
    assert.equal(low, allocate([supply, supply, bid]).orders[2].allocation);
    assert.equal(high, allocate([1, 1, bid]).orders[2].allocation);
    assert.ok(low <= high && high <= bid);
  }
});

test("the receipt curve matches each integer request and its refund", () => {
  for (const [a, b] of [
    ...examples,
    pair[1],
    [1, 1],
    [999, 1000],
    [1001, 999],
  ]) {
    const cap = allocate([a, b, supply]).orders[2].allocation;
    for (let bid = 1; bid <= supply; bid++) {
      const r = allocate([a, b, bid]).orders[2];
      const { low, high } = sealedBounds(bid);
      assert.ok(low <= r.allocation && r.allocation <= high);
      assert.equal(r.allocation, Math.min(bid, cap));
      assert.equal(r.refund, Math.max(0, bid - cap));
    }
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
test("the last seat experiment counts ordered positive splits with equal demand, including exact thresholds", () => {
  const result = enumerateFills();
  assert.deepEqual(
    [result.fills.length, result.distinct, result.min, result.max],
    [2999, 500, 1000, 1499],
  );
  assert.deepEqual(
    targets.map((n) => result.meeting(n)),
    [2999, 1600, 1200, 800],
  );
  assert.equal(result.meeting(1500), 0);
  assert.equal(result.meeting(1499), 4);
  for (const [i, fill] of result.fills.entries()) {
    const [a, b, c] = splitAt(i + 1);
    assert.equal(a + b + c, 4800);
    assert.equal(c, 1800);
    assert.equal(fill, Math.floor((3000 - Math.min(a, b, 1000)) / 2));
    assert.equal(result.fills.at(-1 - i), fill);
  }
});
test("only exact inputs match A or B and invalid splits cannot enter a simulation", () => {
  for (const [i, row] of pair.entries()) {
    assert.deepEqual(splitAt(row[0]), row);
    assert.equal(exampleName(row), i ? "B" : "A");
  }
  assert.equal(exampleName([600, 2400, 1700]), undefined);
  assert.equal(exampleName([2400, 600, 1800]), undefined);
  for (const n of [0, 3000, -1, 1500.1, NaN, Infinity])
    assert.throws(() => splitAt(n));
});
