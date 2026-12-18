import { test } from "node:test";
import assert from "node:assert/strict";
import { runComparison } from "../src/paired.mts";
import { checkPair, checkRound, parseRun, inspectRun } from "../src/replay.mts";
import fixture from "../fixtures/sample.json" with { type: "json" };
import probe from "../artifacts/contracts/test/CallProbe.sol/CallProbe.json" with { type: "json" };

const parse = (patch = {}) =>
  parseRun(JSON.stringify({ ...fixture, ...patch }));
const replay = (signal = new AbortController().signal) =>
  checkRound(parse(), "replay", performance.now(), signal);
const block = { number: "0x64", hash: "0x" + "11".repeat(32) };
const respond = (result) => Response.json({ jsonrpc: "2.0", id: 1, result });
test("only imports checked inputs, discarding supplied RPC, outcome, and code", () => {
  const { from, handles, proofs } = fixture;
  assert.deepEqual(
    parse({ rpc: "file:///tmp", block: 7, result: "OK", bytecode: "0x00" }),
    { from, handles, proofs },
  );
});
test("rejects malformed files, changed hashes, wrong versions, and repeated handles", () => {
  assert.throws(() => parseRun("x".repeat(96 * 1024 + 1)), /BAD_FILE/);
  assert.throws(() => parseRun("{"), /BAD_FILE/);
  for (const patch of [
    { chainId: 1 },
    { schema: "v1" },
    { saleRuntimeHash: "0x01" },
    { probeRuntimeHash: "0x01" },
  ])
    assert.throws(() => parse(patch), /VERSION/);
  for (const patch of [
    { from: "0x01" },
    { inputHash: "0x01" },
    { handles: [] },
    { handles: Array(3).fill(fixture.handles[0]) },
    { proofs: ["0xff", ...fixture.proofs.slice(1)] },
    { proofs: [{}, 1, null] },
  ])
    assert.throws(() => parse(patch), /BAD_FILE/);
});
test("uses backup RPC after a transport failure, checks network and pins call to block", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const { method, params } = JSON.parse(opts.body);
    seen.push(method);
    if (url === "https://bsc-testnet.bnbchain.org") throw Error("offline");
    assert.equal(url, "https://bsc-testnet-dataseed.bnbchain.org");
    if (method === "eth_chainId") return respond("0x61");
    if (method === "eth_getBlockByNumber") return respond(block);
    assert.equal(method, "eth_call");
    assert.equal(params[1], block.number);
    assert.equal(params[0].from, fixture.from);
    assert.ok(params[0].data.startsWith(probe.bytecode));
    return respond(probe.deployedBytecode);
  });
  const log = await replay();
  assert.deepEqual(seen, [
    "eth_chainId",
    "eth_chainId",
    "eth_getBlockByNumber",
    "eth_call",
    "eth_getBlockByNumber",
  ]);
  assert.equal(log.block, 100);
  assert.equal(log.blockHash, block.hash);
  assert.equal(log.inputHash, fixture.inputHash);
});
test("refuses the wrong network before simulation", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", async () => respond("0x38"));
  await assert.rejects(replay(), /CHAIN/);
  assert.equal(spy.mock.callCount(), 2);
  for (const c of spy.mock.calls)
    assert.equal(JSON.parse(c.arguments[1].body).method, "eth_chainId");
});
test("no retry or success for a contract revert or unexpected runtime", async (t) => {
  let last;
  const spy = t.mock.method(globalThis, "fetch", async (url, opts) => {
    const { method } = JSON.parse(opts.body);
    if (method === "eth_chainId") return respond("0x61");
    if (method === "eth_getBlockByNumber") return respond(block);
    return last;
  });
  last = Response.json({ error: { code: 3, message: "execution reverted" } });
  await assert.rejects(replay(), /CALL_REVERTED/);
  assert.equal(spy.mock.callCount(), 3);
  last = respond("0x01");
  await assert.rejects(replay(), /RUNTIME/);
  assert.equal(spy.mock.callCount(), 6);
});
test("cancelled checks make no further requests", async (t) => {
  const controller = new AbortController();
  const spy = t.mock.method(globalThis, "fetch", async () => {
    controller.abort();
    throw Error("unreachable");
  });
  await assert.rejects(replay(controller.signal), { name: "AbortError" });
  await assert.rejects(replay(controller.signal), { name: "AbortError" });
  assert.equal(spy.mock.callCount(), 1);
});
test("paired examples are distinct, reuse one block and must both pass", async (t) => {
  const sent = [];
  let changed = false,
    mismatch = false;
  t.mock.method(globalThis, "fetch", async (host, opts) => {
    const { method, params } = JSON.parse(opts.body);
    if (method === "eth_chainId") return respond("0x61");
    if (method === "eth_getBlockByNumber") {
      if (changed && params[0] !== "latest")
        return respond({ ...block, hash: "0x" + "22".repeat(32) });
      return respond(block);
    }
    sent.push(params);
    return respond(
      mismatch && sent.length % 2 === 0 ? "0x00" : probe.deployedBytecode,
    );
  });
  const signal = new AbortController().signal;
  const report = await runComparison(signal);
  assert.equal(sent.length, 2);
  assert.equal(sent[0][1], block.number);
  assert.equal(sent[1][1], block.number);
  assert.equal(sent[0][0].from, sent[1][0].from);
  assert.notEqual(sent[0][0].data, sent[1][0].data);
  assert.equal(report.inputs[0], fixture.inputHash);
  await assert.rejects(checkPair(parse(), parse(), signal), /PAIR/);
  mismatch = true;
  await assert.rejects(runComparison(signal), /RUNTIME/);
  mismatch = false;
  changed = true;
  await assert.rejects(runComparison(signal), /REORG/);
});
test("local inspection keeps only verified replay inputs without network access", (t) => {
  const spy = t.mock.method(globalThis, "fetch", () => {
    throw Error("unexpected network");
  });
  const checked = inspectRun(
    JSON.stringify({
      ...fixture,
      block: 9876,
      mode: "fake",
      rpc: "https://invalid.example",
    }),
  );
  assert.deepEqual(checked, { inputs: parse(), inputHash: fixture.inputHash });
  assert.equal(spy.mock.callCount(), 0);
});
test("single replays recheck the block hash and reject a changed snapshot", async (t) => {
  const confirmed = [];
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    const { method, params } = JSON.parse(opts.body);
    if (method === "eth_chainId") return respond("0x61");
    if (method === "eth_call") return respond(probe.deployedBytecode);
    if (params[0] === "latest") return respond(block);
    confirmed.push(params[0]);
    return respond({ ...block, hash: "0x" + "52".repeat(32) });
  });
  await assert.rejects(replay(), /REORG/);
  assert.deepEqual(confirmed, [block.number, block.number]);
});
