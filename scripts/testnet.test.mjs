import { test } from "node:test";
import assert from "node:assert/strict";
import {
  estimateWithoutWallet,
  walletQuote,
  needsFeeReview,
} from "../src/deployment.mts";
import { simulateGuided } from "../src/guidedCall.mts";
import guided from "../src/guidedBuild.mts";
import standard from "../src/saleBuild.mts";
import { ensureTestnet } from "../src/testnet.mts";
import {
  transactionFragment,
  readTransactionFragment,
} from "../src/journalUrl.mts";
import {
  rehearseGuided,
  readGuidedReport,
  readGuidedFragment,
  readRehearsal,
  runBrowserSample,
  rehearsalLimit,
} from "../src/guidedReplay.mts";
import { guidedLink } from "../src/guidedUrl.mts";
import savedReport from "../docs/guided-report.json" with { type: "json" };
import {
  concat,
  keccak256,
  getCreateAddress,
  Interface,
  parseEther,
} from "ethers";
import { simulatedBlock } from "./budget-example.mjs";
import { estimateGuidedRound } from "../src/roundBudget.mts";
import samples from "../fixtures/guided.json" with { type: "json" };
import probe from "../artifacts/contracts/test/GuidedCallProbe.sol/GuidedCallProbe.json" with { type: "json" };

function simulate({
  chain = "0x1",
  error,
  activate = true,
  ignoreSwitch = false,
} = {}) {
  const calls = [];
  let missing = error;
  const wallet = {
    async request({ method, params }) {
      calls.push(method);
      if (method === "eth_chainId") return chain;
      if (method === "wallet_switchEthereumChain") {
        assert.deepEqual(params, [{ chainId: "0x61" }]);
        if (missing) throw missing;
        if (!ignoreSwitch) chain = "0x61";
      } else if (method === "wallet_addEthereumChain") {
        assert.equal(params[0].chainId, "0x61");
        assert.equal(params[0].nativeCurrency.symbol, "tBNB");
        assert.deepEqual(params[0].rpcUrls, [
          "https://bsc-testnet.bnbchain.org",
        ]);
        assert.deepEqual(params[0].blockExplorerUrls, [
          "https://testnet.bscscan.com/",
        ]);
        missing = null;
        if (activate) chain = "0x61";
      } else assert.fail("unexpected wallet method " + method);
    },
  };
  return { calls, run: () => ensureTestnet(wallet) };
}

const sale = "0x" + "AB".repeat(20);
const records = [
  "deploy",
  "join",
  "join",
  "join",
  "settle",
  "claim",
  "claim",
  "claim",
].map((action, i) => ({
  action,
  block: Number.MAX_SAFE_INTEGER - (7 - i),
  hash: "0x" + String(i + 1).repeat(64),
}));
test("the transaction link only contains public references, even for eight steps", () => {
  const fragment = transactionFragment(
    sale,
    records.map((r) => ({
      ...r,
      bid: 1709,
      permit: "private",
      result: "complete",
      rpc: "https://other.invalid",
    })),
  );
  assert.ok(fragment.length <= 800);
  assert.doesNotMatch(fragment, /private|https|complete|1709/);
  assert.deepEqual(readTransactionFragment(fragment), {
    address: sale.toLowerCase(),
    transactions: records,
  });
});
test("transaction links reject extra fields, duplicate references and unsupported versions", () => {
  const valid = transactionFragment(sale, [records[0]]);
  for (const input of [
    valid.replace("#v1/97/", "#v1/56/"),
    valid.replace("#v1/", "#v2/"),
    valid + "/",
    valid + "?sale=0x1",
    valid + ".1",
    valid + "/" + valid.split("/").at(-1),
    valid.replace("deploy", "other"),
    valid.replace(sale.slice(2).toLowerCase(), "0".repeat(40)),
    valid.replace("1".repeat(64), "0".repeat(64)),
    valid.slice(0, -1),
    "x".repeat(801),
  ])
    assert.throws(() => readTransactionFragment(input), /LINK/);
});
test("invalid transaction counts or block numbers cannot be encoded", () => {
  for (const items of [
    [],
    [...records, records[1]],
    ...[0, -1, 0.1, 1e18].map((block) => [{ ...records[0], block }]),
  ])
    assert.throws(() => transactionFragment(sale, items), /LINK/);
});

test("selected testnet needs no network prompt", async () => {
  const w = simulate({ chain: "0x61" });
  await w.run();
  assert.deepEqual(w.calls, ["eth_chainId"]);
});
test("only add an unknown testnet, without a duplicate switch prompt", async () => {
  const w = simulate({ error: { code: 4902 } });
  await w.run();
  assert.deepEqual(
    w.calls.filter((m) => m.startsWith("wallet_")),
    ["wallet_switchEthereumChain", "wallet_addEthereumChain"],
  );
});
test("switch again if a wallet adds the network without selecting it", async () => {
  const w = simulate({
    error: { code: -32603, data: { originalError: { code: 4902 } } },
    activate: false,
  });
  await w.run();
  assert.deepEqual(
    w.calls.filter((m) => m.startsWith("wallet_")),
    [
      "wallet_switchEthereumChain",
      "wallet_addEthereumChain",
      "wallet_switchEthereumChain",
    ],
  );
});
test("a cancelled request never falls through to add chain", async () => {
  const error = { code: 4001, data: { originalError: { code: 4902 } } };
  const w = simulate({ error });
  await assert.rejects(w.run(), (e) => e === error);
  assert.deepEqual(w.calls, ["eth_chainId", "wallet_switchEthereumChain"]);
});
test("a successful wallet response on the wrong network cannot proceed", async () => {
  const w = simulate({ ignoreSwitch: true });
  await assert.rejects(w.run(), /CHAIN/);
});
test("unsupported switching leaves the user on the manual path", async () => {
  for (const code of [4200, -32601]) {
    const w = simulate({ error: { code } });
    await assert.rejects(w.run(), /CHAIN/);
    assert.deepEqual(w.calls, ["eth_chainId", "wallet_switchEthereumChain"]);
  }
});

const price = "0x5f5e100";
const gas = "0x100000";
const hash = "0x" + "11".repeat(32);
function node(t, override = () => undefined) {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { method, params } = JSON.parse(init.body);
    requests.push({ url, method, params });
    const defaults = {
      eth_chainId: "0x61",
      eth_getBlockByNumber: { number: "0x42", hash },
      eth_gasPrice: price,
      eth_estimateGas: gas,
      eth_call:
        params[0]?.data === guided.bytecode
          ? guided.deployedBytecode
          : standard.deployedBytecode,
    };
    const result = override(method, params, url) ?? defaults[method];
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  });
  return requests;
}
test("guided presets run distinct read-only calls and confirm the pinned block", async (t) => {
  const requests = node(t, (method) =>
    method === "eth_call" ? probe.deployedBytecode : undefined,
  );
  assert.deepEqual(
    samples.map((s) => s.bid),
    [900, 1800, 3000],
  );
  assert.equal(new Set(samples.map((s) => s.inputHash)).size, 3);
  for (const sample of samples) {
    const report = await rehearseGuided(
      sample.bid,
      new AbortController().signal,
    );
    const log = requests.splice(0);
    assert.deepEqual(
      log.map((r) => r.method),
      [
        "eth_chainId",
        "eth_getBlockByNumber",
        "eth_call",
        "eth_getBlockByNumber",
      ],
    );
    const [tx, block] = log[2].params;
    assert.deepEqual(Object.keys(tx).sort(), ["data", "from", "value"]);
    assert.equal(tx.value, "0x0");
    assert.equal(tx.from, sample.from);
    assert.ok(tx.data.startsWith(probe.bytecode));
    assert.equal(keccak256(concat([tx.from, tx.data])), sample.inputHash);
    assert.equal(block, "0x42");
    assert.deepEqual(log[3].params, ["0x42", false]);
    assert.equal(report.inputHash, sample.inputHash);
    assert.equal(report.sampleBid, sample.bid);
    assert.equal(report.blockHash, hash);
    assert.equal(report.saleRuntimeHash, keccak256(guided.deployedBytecode));
    assert.equal(report.block, 66);
    assert.equal(report.chainId, 97);
  }
});
test("guided replay rejects arbitrary input or a cancelled task before contacting the node", async (t) => {
  const requests = node(t);
  await assert.rejects(
    rehearseGuided(901, new AbortController().signal),
    /SAMPLE/,
  );
  await assert.rejects(rehearseGuided(1800, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(requests.length, 0);
});
test("a browser export is a local sample reference with no trusted verdict or endpoint", (t) => {
  const requests = node(t);
  const ref = readGuidedReport(JSON.stringify(savedReport));
  assert.deepEqual(Object.keys(ref).sort(), [
    "block",
    "blockHash",
    "inputHash",
    "sampleBid",
  ]);
  const fragment = new URL(guidedLink(savedReport), "https://example.org/")
    .hash;
  assert.deepEqual(readGuidedFragment(fragment), ref);
  const flipped = Object.fromEntries(Object.entries(savedReport).reverse());
  assert.deepEqual(readGuidedReport(JSON.stringify(flipped)), ref);
  for (const change of [
    { chainId: 56 },
    { block: 0 },
    { block: -1 },
    { block: 1.2 },
    { blockHash: "0x" + "00".repeat(32) },
    { sampleBid: 900 },
    { inputHash: hash },
    { probeRuntimeHash: hash },
    { saleRuntimeHash: hash },
    { node: "https://example.org" },
    { checkedAccess: { ...savedReport.checkedAccess, publicDecryption: true } },
    { checkedAccess: { ...savedReport.checkedAccess, granted: ["public"] } },
    { scope: "confirmed" },
  ])
    assert.throws(
      () => readGuidedReport(JSON.stringify({ ...savedReport, ...change })),
      /REFERENCE/,
    );
  for (const text of ["{}", "[]", "null", "invalid", " ".repeat(8193)])
    assert.throws(() => readGuidedReport(text), /REFERENCE/);
  for (const bad of [
    fragment + "/",
    fragment.replace("/97/", "/56/"),
    fragment.replace("/1800/", "/900/"),
    fragment.replace(String(savedReport.block), "0"),
    fragment.replace(String(savedReport.block), "9007199254740992"),
    fragment.slice(0, -1),
    fragment.replace("sample1", "v1"),
    fragment + "?rpc=other",
  ]) {
    assert.throws(() => readGuidedFragment(bad), /REFERENCE/);
  }
  assert.equal(requests.length, 0);
});
test("saved rehearsals use only the requested block and the exact built-in input", async (t) => {
  const requests = node(t, (method) =>
    method === "eth_call" ? probe.deployedBytecode : undefined,
  );
  const pin = readGuidedReport(
    JSON.stringify({ ...savedReport, block: 66, blockHash: hash }),
  );
  await assert.rejects(
    rehearseGuided(900, new AbortController().signal, pin),
    /REFERENCE/,
  );
  assert.equal(requests.length, 0);
  const report = await rehearseGuided(1800, new AbortController().signal, pin);
  assert.deepEqual(report, { ...savedReport, block: 66, blockHash: hash });
  assert.deepEqual(
    requests.slice(1).map((r) => r.params.at(r.method === "eth_call" ? 1 : 0)),
    ["0x42", "0x42", "0x42"],
  );
  const { from, data } = requests[2].params[0];
  assert.equal(keccak256(concat([from, data])), pin.inputHash);
});
test("a changed saved block never becomes a run on latest", async (t) => {
  const requests = node(t);
  const pin = readGuidedReport(JSON.stringify({ ...savedReport, block: 66 }));
  await assert.rejects(
    rehearseGuided(1800, new AbortController().signal, pin),
    /BLOCK_MISMATCH/,
  );
  assert.ok(
    requests.every(
      (r) =>
        r.method === "eth_chainId" ||
        (r.method === "eth_getBlockByNumber" && r.params[0] === "0x42"),
    ),
  );
});
test("browser replay reconstructs the exact original call from the exported input and local code", async (t) => {
  const requests = node(t, (method) =>
    method === "eth_call" ? probe.deployedBytecode : undefined,
  );
  const signal = new AbortController().signal;
  const report = await runBrowserSample(samples[0], signal);
  assert.equal(report.schema, "blindlaunch-browser-v1");
  assert.equal(report.inputHash, samples[0].inputHash);
  assert.ok(!("sampleBid" in report || "checkedAccess" in report));
  const first = requests.splice(0);
  const ref = readRehearsal(JSON.stringify(report));
  assert.deepEqual(ref, report);
  assert.deepEqual(
    readRehearsal(JSON.stringify(savedReport)),
    readGuidedReport(JSON.stringify(savedReport)),
  );
  assert.equal(requests.length, 0);
  assert.deepEqual(await runBrowserSample(ref, signal, ref), report);
  assert.deepEqual(requests[2].params, first[2].params);
  assert.deepEqual(
    requests.map((r) => r.method),
    ["eth_chainId", "eth_getBlockByNumber", "eth_call", "eth_getBlockByNumber"],
  );
  assert.equal(requests[1].params[0], "0x42");
  assert.equal(requests[3].params[0], "0x42");
});
test("browser exports reject unsupported fields, malformed inputs and inconsistent hashes offline", async (t) => {
  const requests = node(t, (method) =>
    method === "eth_call" ? probe.deployedBytecode : undefined,
  );
  const report = await runBrowserSample(
    samples[0],
    new AbortController().signal,
  );
  requests.length = 0;
  for (const change of [
    { schema: "blindlaunch-guided-v1" },
    { chainId: 56 },
    { from: "0xab" },
    { from: "0x" + "aa".repeat(20) },
    { block: 0 },
    { block: 3.4 },
    { blockHash: "0x" + "00".repeat(32) },
    { inputHash: undefined },
    { handle: hash },
    { proof: "0x" },
    { proof: "0xabc" },
    { proof: "0x1234" },
    { proof: "0x" + "00".repeat(8193) },
    { probeRuntimeHash: hash },
    { saleRuntimeHash: hash },
    { inputHash: hash },
    { sampleBid: 900 },
    { confirmed: true },
    { to: report.from },
    { rpc: "https://example.org" },
  ])
    assert.throws(
      () => readRehearsal(JSON.stringify({ ...report, ...change })),
      /REFERENCE/,
    );
  for (const text of ["null", "{", " ".repeat(rehearsalLimit + 1)])
    assert.throws(() => readRehearsal(text), /REFERENCE/);
  assert.throws(() => readGuidedReport(JSON.stringify(report)), /REFERENCE/);
  assert.equal(requests.length, 0);
});
test("a browser file with a different block hash cannot silently simulate on the latest block", async (t) => {
  const requests = node(t, (method) =>
    method === "eth_call" ? probe.deployedBytecode : undefined,
  );
  const signal = new AbortController().signal;
  const ref = await runBrowserSample(samples[1], signal);
  requests.length = 0;
  await assert.rejects(
    runBrowserSample(ref, signal, {
      ...ref,
      blockHash: "0x" + "ab".repeat(32),
    }),
    /BLOCK_MISMATCH/,
  );
  assert.ok(
    requests.every(
      (r) =>
        r.method === "eth_chainId" ||
        (r.method === "eth_getBlockByNumber" && r.params[0] === "0x42"),
    ),
  );
});
test("guided replay rejects an unrelated runtime", async (t) => {
  const requests = node(t);
  await assert.rejects(
    rehearseGuided(900, new AbortController().signal),
    /RUNTIME/,
  );
  assert.equal(requests.filter((r) => r.method === "eth_call").length, 1);
});
test("guided replay rejects a changed block after a successful call", async (t) => {
  node(t, (method, params) => {
    if (method === "eth_call") return probe.deployedBytecode;
    if (method === "eth_getBlockByNumber" && params[0] === "0x42")
      return { number: "0x42", hash: "0x" + "fe".repeat(32) };
  });
  await assert.rejects(
    rehearseGuided(3000, new AbortController().signal),
    /REORG/,
  );
});
test("guided budget uses four separate zero-value calls for one public sample, tied to a rechecked parent", async (t) => {
  const requests = node(t, (m) =>
    m === "eth_simulateV1" ? simulatedBlock(hash) : undefined,
  );
  const estimate = await estimateGuidedRound(new AbortController().signal);
  assert.equal(estimate.fee, "0.0002657637");
  assert.equal(estimate.block, 66);
  assert.equal(estimate.gwei, "0.1");
  assert.equal(estimate.shortfall, undefined);
  assert.deepEqual(
    estimate.steps.map((s) => s.action),
    ["deploy", "join", "settle", "claim"],
  );
  assert.equal(
    estimate.steps.reduce((a, s) => a + parseEther(s.fee), 0n),
    parseEther(estimate.fee),
  );
  assert.deepEqual(
    requests.map((r) => r.method),
    [
      "eth_chainId",
      "eth_getBlockByNumber",
      "eth_simulateV1",
      "eth_gasPrice",
      "eth_getBlockByNumber",
    ],
  );
  const [simulation, tag] = requests[2].params;
  assert.equal(tag, "0x42");
  assert.deepEqual(requests[4].params, [tag, false]);
  assert.equal(simulation.blockStateCalls.length, 1);
  const { calls, stateOverrides } = simulation.blockStateCalls[0];
  const from = getCreateAddress({ from: samples[1].from, nonce: 0 });
  const to = getCreateAddress({ from, nonce: 1 });
  assert.deepEqual(stateOverrides, { [from]: { nonce: "0x1" } });
  const abi = new Interface(guided.abi);
  assert.deepEqual(calls, [
    { from, data: guided.bytecode, value: "0x0" },
    ...["join", "settle", "claim"].map((fn) => ({
      from,
      to,
      value: "0x0",
      data: abi.encodeFunctionData(
        fn,
        fn === "join" ? [samples[1].handle, samples[1].proof] : [],
      ),
    })),
  ]);
});
test("guided budget reuses wallet pricing locally and warns if the last transaction is short by one wei", async (t) => {
  const requests = node(t, (m) =>
    m === "eth_simulateV1" ? simulatedBlock(hash) : undefined,
  );
  const signal = new AbortController().signal;
  await estimateGuidedRound(signal);
  const publicRequests = requests.splice(0);
  const total = (1048576n + 488248n + 313804n + 333615n) * 200000000n;
  const quote = walletQuote(
    true,
    guided.deployedBytecode,
    gas,
    "0xbebc200",
    "0x" + (total - 1n).toString(16),
  );
  assert.equal(quote.funded, true);
  const estimate = await estimateGuidedRound(signal, quote);
  assert.deepEqual(requests, publicRequests);
  assert.equal(estimate.gwei, "0.2");
  assert.equal(estimate.steps[0].fee, quote.fee);
  assert.equal(parseEther(estimate.fee), total);
  assert.equal(parseEther(estimate.shortfall), 1n);
});
test("an incomplete or inconsistent block never returns a four-step budget", async (t) => {
  let change;
  node(t, (m) => {
    if (m === "eth_simulateV1") {
      const result = simulatedBlock(hash);
      change(result[0]);
      return result;
    }
  });
  for (change of [
    (b) => (b.parentHash = "0x" + "ff".repeat(32)),
    (b) => (b.number = "0x44"),
    (b) => b.calls.pop(),
    (b) => (b.calls[0].returnData = "0x00"),
    (b) => (b.calls[1].status = "0x0"),
    (b) => (b.calls[2].logs = []),
    (b) => (b.calls[3].logs[0].address = samples[1].from),
    (b) => (b.calls[1].logs[0].data = hash),
    (b) => (b.calls[3].logs[0].topics[1] = hash),
    (b) => (b.calls[2].gasUsed = "0x0"),
    (b) => (b.calls[0].gasUsed = "123"),
  ])
    await assert.rejects(
      estimateGuidedRound(new AbortController().signal),
      /RUNTIME|BUDGET/,
    );
});
test("guided budget fails on a reorg or cancellation", async (t) => {
  node(t, (m, p) => {
    if (m === "eth_simulateV1") return simulatedBlock(hash);
    if (m === "eth_getBlockByNumber" && p[0] === "0x42")
      return { number: "0x42", hash: "0x" + "ee".repeat(32) };
  });
  await assert.rejects(
    estimateGuidedRound(new AbortController().signal),
    /REORG/,
  );
  await assert.rejects(estimateGuidedRound(AbortSignal.abort()), {
    name: "AbortError",
  });
});
test("a public fee pins both deployment simulations and rechecks the same block without an account", async (t) => {
  const requests = node(t);
  for (const [flag, build] of [
    [true, guided],
    [false, standard],
  ]) {
    const preview = await estimateWithoutWallet(
      flag,
      new AbortController().signal,
    );
    assert.deepEqual(preview, {
      block: 66,
      units: "1,048,576",
      gwei: "0.1",
      fee: "0.0001048576",
    });
    const tx = { data: build.bytecode, value: "0x0" };
    assert.deepEqual(
      requests.splice(0).map((r) => [r.method, r.params]),
      [
        ["eth_chainId", []],
        ["eth_getBlockByNumber", ["latest", false]],
        ["eth_call", [tx, "0x42"]],
        ["eth_estimateGas", [tx, "0x42"]],
        ["eth_gasPrice", []],
        ["eth_getBlockByNumber", ["0x42", false]],
      ],
    );
  }
});
test("a wrong chain prevents simulations and a replaced block invalidates its estimate", async (t) => {
  let wrong = true;
  const requests = node(t, (method, params) => {
    if (method === "eth_chainId" && wrong) return "0x38";
    if (method === "eth_getBlockByNumber" && params[0] !== "latest")
      return { number: "0x42", hash: "0x" + "22".repeat(32) };
  });
  await assert.rejects(
    estimateWithoutWallet(true, new AbortController().signal),
    /CHAIN/,
  );
  assert.ok(requests.every((r) => r.method === "eth_chainId"));
  wrong = false;
  await assert.rejects(
    estimateWithoutWallet(true, new AbortController().signal),
    /REORG/,
  );
});
test("mismatched code stops the estimate, and cancellation never retries on another host", async (t) => {
  const controller = new AbortController();
  let abort = false;
  const requests = node(t, (method) => {
    if (method === "eth_chainId" && abort) controller.abort();
    if (method === "eth_call") return standard.deployedBytecode;
  });
  await assert.rejects(
    estimateWithoutWallet(true, controller.signal),
    /RUNTIME/,
  );
  abort = true;
  await assert.rejects(estimateWithoutWallet(true, controller.signal), {
    name: "AbortError",
  });
  assert.equal(new Set(requests.map((r) => r.url)).size, 1);
});
test("fee increases as small as one wei require review, even for large decimal prices", () => {
  assert.equal(needsFeeReview("0.001", "0.001000000000000001"), true);
  assert.equal(needsFeeReview("10.000000000000000001", "10.0"), false);
  assert.equal(needsFeeReview("0.0010", "0.001"), false);
});
test("malformed proofs never reach the BSC simulation", async (t) => {
  const requests = node(t);
  for (const patch of [
    { proof: "0x" },
    { proof: "0xabc" },
    { handle: "0x00" },
    { proof: "not-hex" },
  ]) {
    await assert.rejects(
      simulateGuided({ ...samples[0], ...patch }, new AbortController().signal),
      /PROOF/,
    );
  }
  await assert.rejects(
    simulateGuided(
      { ...samples[0], inputHash: hash },
      new AbortController().signal,
    ),
    /SAMPLE/,
  );
  assert.equal(requests.length, 0);
});
test("wallet preflight computes the exact gap even at one wei and rejects invalid RPC results", () => {
  const code = guided.deployedBytecode;
  const wei = BigInt(gas) * BigInt(price);
  const enough = walletQuote(true, code, gas, price, "0x" + wei.toString(16));
  assert.equal(enough.shortfall, undefined);
  assert.equal(enough.funded, true);
  const low = walletQuote(
    true,
    code,
    gas,
    price,
    "0x" + (wei - 1n).toString(16),
  );
  assert.equal(low.shortfall, "0.000000000000000001");
  assert.equal(low.funded, false);
  for (const v of ["0x0", "-1", "0x", "0x" + "a".repeat(65), 2, null]) {
    assert.throws(() => walletQuote(true, code, v, price, "0x1"), /RPC/);
    assert.throws(() => walletQuote(true, code, gas, v, "0x1"), /RPC/);
  }
  assert.throws(() => walletQuote(false, code, gas, price, "0x1"), /RUNTIME/);
  assert.throws(() => walletQuote(true, code, gas, price, "100"), /RPC/);
});
