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

test("Studio eight-wallet replay checks the pinned parent, every sale event and all 33 asset routes", async () => {
  const { checkEight, eightCalls } = await import("../src/studioEight.mts");
  const { Interface, getCreateAddress, ZeroAddress, toBeHex } =
    await import("ethers");
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const sale = require("../artifacts/contracts/StudioSale.sol/StudioSale.json");
  const token = require("../artifacts/contracts/StudioSale.sol/RoundAsset.json");
  const calls = await eightCalls();
  const { from } = calls[0];
  const addr = calls[1].to;
  const usd = getCreateAddress({ from: addr, nonce: 1 });
  const asset = getCreateAddress({ from: addr, nonce: 2 });
  const buyer = (i) => calls[i + 1].from;
  assert.equal(calls.length, 13);
  assert.equal(new Set(calls.slice(1, 9).map((c) => c.from)).size, 8);
  const abi = new Interface(sale.abi),
    coin = new Interface(token.abi);
  const event = (name, params) => ({
    address: addr,
    ...abi.encodeEventLog(abi.getEvent(name), params),
  });
  let id = 0;
  const transfer = (address, src, dst) => ({
    address,
    ...coin.encodeEventLog(coin.getEvent("ConfidentialTransfer"), [
      src,
      dst,
      toBeHex(++id, 32),
    ]),
  });
  const row = (logs, returnData = "0x") => ({
    status: "0x1",
    returnData,
    gasUsed: "0x10000",
    logs,
  });
  const rows = [
    row([event("Opened", [from, usd, asset])], sale.deployedBytecode),
  ];
  for (let i = 0; i < 8; i++)
    rows.push(
      row([
        transfer(usd, ZeroAddress, buyer(i)),
        transfer(usd, buyer(i), addr),
        event("Ordered", [buyer(i), i + 1]),
      ]),
    );
  for (let i = 0; i < 8; i += 2) {
    const logs = [];
    for (const j of [i, i + 1])
      logs.push(
        transfer(asset, ZeroAddress, buyer(j)),
        transfer(usd, addr, buyer(j)),
        event("Delivered", [buyer(j)]),
      );
    if (i === 6) logs.push(transfer(usd, addr, from), event("Settled", [8]));
    rows.push(row(logs));
  }
  assert.equal(id, 33);
  const reader = { block: 100, blockHash: "0x" + "be".repeat(32) };
  const raw = [{ calls: rows, parentHash: reader.blockHash, number: "0x65" }];
  assert.equal(checkEight(raw, reader).used, 13 * 65536);
  for (const change of [
    (r) => (r.parentHash = "0x"),
    (r) => r.calls.pop(),
    (r) => (r.calls[0].returnData = "0x"),
    (r) => (r.calls[1].status = "0x0"),
    (r) => r.calls[8].logs.pop(),
    (r) => r.calls[9].logs.splice(0, 1),
    (r) => (r.calls[10].logs[1] = transfer(usd, addr, buyer(7))),
    (r) => (r.calls[12].logs[6] = transfer(usd, addr, buyer(2))),
    (r) => (r.calls[12].gasUsed = "0x0"),
  ]) {
    const bad = structuredClone(raw);
    change(bad[0]);
    assert.throws(() => checkEight(bad, reader));
  }
});
