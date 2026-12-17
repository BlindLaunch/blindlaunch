import { test } from "node:test";
import assert from "node:assert/strict";
import { AbiCoder, keccak256, concat } from "ethers";
import { decodeTrace, runTrace } from "../src/trace.mts";
import { operations } from "../src/traceKeys.mts";
import trace from "../artifacts/contracts/test/RoundTrace.sol/RoundTrace.json" with { type: "json" };
import sale from "../artifacts/contracts/BlindLaunch.sol/BlindLaunch.json" with { type: "json" };
import saved from "../fixtures/trace.json" with { type: "json" };
import first from "../fixtures/sample.json" with { type: "json" };
import second from "../fixtures/comparison.json" with { type: "json" };
const abi = AbiCoder.defaultAbiCoder();
const runtime = keccak256(sale.deployedBytecode);
const digest = "0x" + "11".repeat(32);
const measured = Array(8).fill(10);
function encode({
  version = 0x424c0001,
  code = runtime,
  inputs = digest,
  fields = [6, 6, 12],
  gas = measured,
} = {}) {
  return abi.encode(
    ["uint32", "bytes32", "bytes32", "uint256[3]", "uint256[8]"],
    [version, code, inputs, fields, gas],
  );
}
test("recorded report matches current bytecode, both fixtures, and the eight-step sums", () => {
  assert.equal(saved.schema, "blindlaunch-trace-v1");
  assert.equal(saved.saleRuntimeHash, runtime);
  assert.equal(saved.traceCreationHash, keccak256(trace.bytecode));
  assert.equal(saved.rounds.length, 2);
  for (const [i, sample] of [first, second].entries()) {
    const params = abi.encode(
      ["bytes32[3]", "bytes[3]"],
      [sample.handles, sample.proofs],
    );
    const round = saved.rounds[i];
    assert.equal(sample.inputHash, round.inputHash);
    assert.equal(
      keccak256(concat([sample.from, trace.bytecode, params])),
      round.callHash,
    );
    assert.deepEqual(round.fields, { bids: 6, settlement: 6, claims: 12 });
    assert.equal(
      operations.reduce((s, key) => s + round.gas[key], 0),
      round.sum,
    );
  }
});
test("rejects wrong report layout, build or sample binding", () => {
  for (const raw of [
    "0x",
    encode() + "00",
    encode({ version: 7 }),
    encode({ code: digest }),
    encode({ inputs: runtime }),
  ])
    assert.throws(() => decodeTrace(raw, digest), /TRACE/);
});
test("checks stage counts and gas bounds without imposing equal gas on the samples", () => {
  for (const fields of [
    [5, 6, 12],
    [6, 0, 12],
    [6, 6, 11],
  ])
    assert.throws(
      () => decodeTrace(encode({ fields }), digest),
      /TRACE_ACCESS/,
    );
  for (const amount of [0n, 2n ** 53n, 2n ** 53n - 1n])
    assert.throws(
      () =>
        decodeTrace(encode({ gas: [amount, ...measured.slice(1)] }), digest),
      /TRACE_GAS/,
    );
  assert.equal(decodeTrace(encode(), digest).sum, 80);
});
test("pins both traces and header recheck, refuses mixed results or a changed block", async (t) => {
  let change = false,
    swap = false;
  const requests = [];
  const block = { number: "0x1220", hash: digest };
  const response = (result) => Response.json({ id: 1, jsonrpc: "2.0", result });
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    const { method, params } = JSON.parse(opts.body);
    if (method === "eth_chainId") return response("0x61");
    if (method === "eth_getBlockByNumber")
      return response(
        change && params[0] !== "latest" ? { ...block, hash: runtime } : block,
      );
    assert.equal(method, "eth_call");
    const [{ from, data }, number] = params;
    assert.equal(number, block.number);
    assert.equal(from, first.from);
    assert.ok(data.startsWith(trace.bytecode));
    const inputs = keccak256("0x" + data.slice(trace.bytecode.length));
    requests.push(inputs);
    const secondCall = requests.length % 2 === 0;
    return response(
      encode({
        inputs: swap && secondCall ? requests[0] : inputs,
        gas: Array(8).fill(secondCall ? 11 : 10),
      }),
    );
  });
  const signal = new AbortController().signal;
  const result = await runTrace(signal);
  assert.equal(requests.length, 2);
  assert.notEqual(requests[0], requests[1]);
  assert.deepEqual(
    result.rounds.map((r) => r.sum),
    [80, 88],
  );
  swap = true;
  await assert.rejects(runTrace(signal), /TRACE_IDENTITY/);
  swap = false;
  change = true;
  await assert.rejects(runTrace(signal), /REORG/);
});
test("aborting before the trace makes no RPC requests", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected request");
  });
  await assert.rejects(runTrace(AbortSignal.abort()), { name: "AbortError" });
  assert.equal(spy.mock.callCount(), 0);
});
