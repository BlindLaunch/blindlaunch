import { test } from "node:test";
import assert from "node:assert/strict";
import { preview, valid, defaults, checkReceipt } from "../src/studio.mts";
test("Studio matches a brute-force cap and conserves both assets for 2 to 8 buyers", () => {
  let seed = 12064;
  function rand(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed % n;
  }
  for (let seats = 2; seats <= 8; seats++)
    for (let i = 0; i < 200; i++) {
      const supply = seats + rand(99),
        price = 1 + rand(100);
      const orders = Array.from({ length: seats }, () => rand(supply + 1));
      const result = preview({ ...defaults, seats, price, supply }, orders);
      let cap = 0;
      while (
        cap < supply &&
        orders.reduce((n, q) => n + Math.min(q, cap + 1), 0) <= supply
      )
        cap++;
      assert.deepEqual(
        result.rows.map((x) => x.allocation),
        orders.map((q) => Math.min(q, cap)),
      );
      assert.ok(result.issued <= supply);
      assert.equal(result.revenue, price * result.issued);
      assert.equal(result.revenue + result.refunds, result.orders * price);
      for (const row of result.rows)
        assert.deepEqual(
          checkReceipt({ supply, price }, [
            row.quantity,
            row.allocation,
            row.cost,
            row.refund,
          ]),
          row,
        );
    }
});
test("Studio validates terms, input ranges and decrypted receipts before display", () => {
  for (const change of [
    { ticker: "TUSD" },
    { ticker: "2BAD" },
    { seats: 9 },
    { price: 0 },
    { price: 0.5 },
    { supply: 7 },
    { minutes: 4 },
  ])
    assert.equal(valid({ ...defaults, ...change }), false);
  for (const values of [
    [0, -1, 0, 1],
    [9000, 1000, 2000, 16000],
    [1, 2, 4, 0],
    [1, 1, 2, 1],
    [1, 1, 1, 1],
    [1, 1, NaN, 0],
    [1, 1, 2],
  ])
    assert.throws(() => checkReceipt(defaults, values));
  for (const bad of [[1.5], [-1], [8001], Array(9).fill(1)])
    assert.throws(() => preview(defaults, bad));
});
