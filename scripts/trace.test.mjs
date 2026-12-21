import { test } from "node:test";
import assert from "node:assert/strict";
import { AbiCoder, keccak256, concat } from "ethers";
import probe from "../artifacts/contracts/test/CallProbe.sol/CallProbe.json" with { type: "json" };
import {
  checkReport,
  decodeTrace,
  runReview,
  runTrace,
} from "../src/trace.mts";
import {
  readReview,
  readReviewFragment,
  reviewFragment,
  encodeReview,
  countReadings,
  maxReviewSize,
} from "../src/reviewFile.mts";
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

test("review retries all four calls on a new block if the first block changes", async (t) => {
  const headers = [
    { number: "0x64", hash: digest },
    { number: "0x65", hash: runtime },
  ];
  const calls = [];
  const steps = [];
  let attempt = -1;
  const response = (result) => Response.json({ id: 1, jsonrpc: "2.0", result });
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    const { method, params } = JSON.parse(opts.body);
    if (method === "eth_chainId") return response("0x61");
    if (method === "eth_getBlockByNumber") {
      if (params[0] === "latest") return response(headers[++attempt]);
      assert.equal(params[0], headers[attempt].number);
      return response({ ...headers[attempt], hash: runtime });
    }
    assert.equal(method, "eth_call");
    const [{ data }, number] = params;
    assert.equal(number, headers[attempt].number);
    calls.push({ data, number });
    if (data.startsWith(probe.bytecode))
      return response(probe.deployedBytecode);
    assert.ok(data.startsWith(trace.bytecode));
    return response(
      encode({
        inputs: keccak256("0x" + data.slice(trace.bytecode.length)),
        gas: Array(8).fill(attempt + 10),
      }),
    );
  });
  const { pair, trace: meter } = await runReview(
    new AbortController().signal,
    (p) => steps.push(p),
  );
  assert.equal(calls.length, 8);
  assert.deepEqual(
    calls.slice(4).map((c) => c.data),
    calls.slice(0, 4).map((c) => c.data),
  );
  assert.deepEqual(
    steps.map((p) => p.step),
    [
      "connecting",
      "claims",
      "meter",
      "confirm",
      "connecting",
      "claims",
      "meter",
      "confirm",
    ],
  );
  assert.equal(pair.block, 101);
  assert.equal(pair.blockHash, runtime);
  assert.equal(meter.block, pair.block);
  assert.equal(meter.blockHash, pair.blockHash);
  assert.deepEqual(
    meter.rounds.map((r) => r.inputHash),
    pair.inputs,
  );
  assert.deepEqual(
    meter.rounds.map((r) => r.sum),
    [88, 88],
  );
});

test("cancelling or failing after the claims check never returns a partial review", async (t) => {
  const headers = { number: "0x64", hash: digest };
  const controller = new AbortController();
  let traces = 0;
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    const { method, params } = JSON.parse(opts.body);
    const response = (result) =>
      Response.json({ id: 1, jsonrpc: "2.0", result });
    if (method === "eth_chainId") return response("0x61");
    if (method === "eth_getBlockByNumber") return response(headers);
    if (params[0].data.startsWith(probe.bytecode))
      return response(probe.deployedBytecode);
    traces++;
    return response("0x");
  });
  await assert.rejects(
    runReview(controller.signal, (p) => {
      if (p.step === "meter") controller.abort();
    }),
    { name: "AbortError" },
  );
  assert.equal(traces, 0);
  await assert.rejects(runReview(new AbortController().signal), /TRACE_FORMAT/);
  assert.ok(traces > 0);
});

function archived() {
  const pair = {
    schema: "blindlaunch-pair-v1",
    chainId: 97,
    block: saved.block,
    blockHash: saved.blockHash,
    from: saved.from,
    saleRuntimeHash: saved.saleRuntimeHash,
    probeRuntimeHash: first.probeRuntimeHash,
    inputs: [first.inputHash, second.inputHash],
  };
  return JSON.parse(encodeReview({ pair, trace: saved }));
}
test("local report import checks both identities and retains only block and readings", () => {
  const full = archived();
  const target = readReview(JSON.stringify(full));
  assert.deepEqual(Object.keys(target).sort(), [
    "block",
    "blockHash",
    "readings",
  ]);
  assert.equal(target.block, saved.block);
  assert.equal(countReadings(target, saved.rounds), 16);
  assert.deepEqual(target, readReview(JSON.stringify(saved)));
  assert.deepEqual(
    target,
    readReview(
      JSON.stringify({ commit: "a".repeat(40), pair: full.pair, trace: saved }),
    ),
  );
  for (const alter of [
    (f) => (f.schema = "bad"),
    (f) => f.pair.block++,
    (f) => (f.pair.blockHash = runtime),
    (f) => (f.pair.chainId = 56),
    (f) => f.pair.inputs.reverse(),
    (f) => (f.pair.probeRuntimeHash = runtime),
    (f) => (f.trace.chainId = 56),
    (f) => (f.trace.from = "0x"),
    (f) => (f.trace.traceCreationHash = digest),
    (f) => (f.trace.saleRuntimeHash = digest),
    (f) => f.trace.rounds.reverse(),
    (f) => (f.trace.rounds[0].callHash = digest),
    (f) => f.trace.rounds[1].sum++,
    (f) => (f.trace.rounds[0].gas.bid1 = 0),
    (f) => (f.trace.rounds[0].gas.claim1 = 1.5),
    (f) => (f.trace.rounds[1].fields.claims = 11),
    (f) => (f.trace.block = f.pair.block = -1),
    (f) => (f.trace.blockHash = f.pair.blockHash = "0x"),
  ]) {
    const file = archived();
    alter(file);
    assert.throws(() => readReview(JSON.stringify(file)), /INVALID_REPORT/);
  }
  assert.throws(
    () => readReview(" ".repeat(maxReviewSize) + JSON.stringify(full)),
    /INVALID_REPORT/,
  );
});
test("original replay checks the exact state and each reading, never falls back to latest", async (t) => {
  const expected = readReview(JSON.stringify(archived()));
  const tag = "0x" + expected.block.toString(16);
  let mode = "ok";
  const calls = [];
  const tags = [];
  const response = (result) => Response.json({ id: 1, jsonrpc: "2.0", result });
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    const { method, params } = JSON.parse(opts.body);
    if (method === "eth_chainId") return response("0x61");
    if (method === "eth_getBlockByNumber") {
      tags.push(params[0]);
      return response({
        number: mode === "wrong height" ? "0x1234" : tag,
        hash: mode === "wrong hash" ? digest : expected.blockHash,
      });
    }
    assert.equal(method, "eth_call");
    tags.push(params[1]);
    calls.push(params[0].data);
    if (mode === "pruned")
      return Response.json({
        error: { code: -32000, message: "missing trie node" },
      });
    if (params[0].data.startsWith(probe.bytecode))
      return response(probe.deployedBytecode);
    const inputs = keccak256(
      "0x" + params[0].data.slice(trace.bytecode.length),
    );
    return response(encode({ inputs, gas: expected.readings[0] }));
  });
  const simulate = (target) =>
    runReview(new AbortController().signal, undefined, target);
  const reports = await simulate(expected);
  assert.equal(reports.trace.block, expected.block);
  assert.equal(reports.pair.blockHash, expected.blockHash);
  assert.deepEqual(readReview(encodeReview(reports)), expected);
  assert.equal(calls.length, 4);
  assert.equal(tags.length, 6);
  for (mode of ["wrong height", "wrong hash"])
    await assert.rejects(simulate(expected), /BLOCK_MISMATCH/);
  assert.equal(calls.length, 4);
  mode = "pruned";
  await assert.rejects(simulate(expected), /HISTORY/);
  mode = "ok";
  const forged = archived();
  forged.trace.rounds[1].gas.bid1++;
  forged.trace.rounds[1].gas.bid2--;
  const changed = readReview(JSON.stringify(forged));
  assert.equal(countReadings(changed, reports.trace.rounds), 14);
  await assert.rejects(simulate(changed), /GAS_MISMATCH/);
  assert.ok(tags.every((t) => t === tag));
});
test("shared references round trip only the public block and 16 readings, rejecting malformed data", () => {
  const hash = reviewFragment(saved);
  const expected = readReview(JSON.stringify(saved));
  assert.deepEqual(readReviewFragment(hash), expected);
  assert.equal(hash.includes(saved.from), false);
  assert.equal(hash.includes("http"), false);
  const parts = hash.split("/");
  assert.equal(parts.length, 6);
  assert.equal(parts[5].split(".").length, 16);
  for (const f of [
    hash.replace("/v1/", "/v2/"),
    hash.replace(parts[2], "0".repeat(parts[2].length)),
    hash.replace("/" + parts[3] + "/", "/0/"),
    hash.replace("/" + parts[3] + "/", "/9007199254740992/"),
    hash.replace(parts[4], "xyz"),
    hash.slice(0, hash.lastIndexOf(".")),
    hash + ".100",
    hash + "?sale=0xdead",
    hash + " ".repeat(451),
    ...[
      "0",
      "001",
      "-2",
      "5e5",
      "12/3",
      "9007199254740991",
      "https://example.invalid",
    ].map((n) => hash.slice(0, hash.lastIndexOf(".") + 1) + n),
  ])
    assert.throws(() => readReviewFragment(f), /INVALID_REPORT/);
});

test("combined check compares latest only after both nodes report missing state", async (t) => {
  const target = readReviewFragment(reviewFragment(saved));
  const old = "0x" + target.block.toString(16);
  const fresh = "0x" + (target.block + 100).toString(16);
  const ok = (result) => Response.json({ jsonrpc: "2.0", id: 1, result });
  const error = (message, code = -32000) =>
    Response.json({ jsonrpc: "2.0", id: 1, error: { code, message } });
  const blocks = [],
    hosts = new Set();
  let mode = "pruned";
  t.mock.method(globalThis, "fetch", async (host, opts) => {
    hosts.add(host);
    const primary = host === [...hosts][0];
    const { method, params } = JSON.parse(opts.body);
    if (method === "eth_chainId") return ok("0x61");
    if (method === "eth_getBlockByNumber") {
      blocks.push(params[0]);
      if (params[0] === old) {
        if (primary && mode === "network") throw new TypeError("Unavailable");
        return ok({
          number: old,
          hash: primary && mode === "mismatch" ? digest : target.blockHash,
        });
      }
      return ok({ number: fresh, hash: runtime });
    }
    assert.equal(method, "eth_call");
    if (
      params[1] === old &&
      mode !== "available" &&
      !(mode === "retry" && !primary)
    ) {
      if (mode === "reverted")
        return error("execution reverted: missing trie node", 3);
      return error("historical state unavailable");
    }
    const { data } = params[0];
    if (data.startsWith(probe.bytecode)) return ok(probe.deployedBytecode);
    const inputs = keccak256("0x" + data.slice(trace.bytecode.length));
    return ok(encode({ inputs, gas: target.readings[0] }));
  });
  const steps = [];
  const run = (input = target) =>
    checkReport(new AbortController().signal, (p) => steps.push(p), input);
  const result = await run();
  assert.equal(result.mode, "fallback");
  assert.equal(hosts.size, 2);
  assert.deepEqual(blocks, [old, old, "latest", fresh]);
  assert.equal(result.reports.pair.block, target.block + 100);
  assert.equal(result.reports.trace.blockHash, runtime);
  assert.ok(steps.slice(-4).every((p) => p.fallbackFrom === target.block));
  blocks.length = 0;
  mode = "mismatch";
  await assert.rejects(run(), /BLOCK_MISMATCH/);
  mode = "network";
  await assert.rejects(run(), TypeError);
  mode = "reverted";
  await assert.rejects(run(), /CALL_REVERTED/);
  mode = "retry";
  assert.equal((await run()).mode, "original");
  mode = "available";
  const wrong = structuredClone(target);
  wrong.readings[1][2]++;
  await assert.rejects(run(wrong), /GAS_MISMATCH/);
  mode = "pruned";
  const controller = new AbortController();
  await assert.rejects(
    checkReport(
      controller.signal,
      (p) => {
        if (p.fallbackFrom) controller.abort();
      },
      target,
    ),
    { name: "AbortError" },
  );
  assert.ok(blocks.every((tag) => tag === old));
});
