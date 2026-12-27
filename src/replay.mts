// A run file supplies data only. The browser and the CLI always use local bytecode
// and the two public BSC testnet RPCs, never a request or URL supplied in a file.
import { AbiCoder, keccak256, concat, getAddress, isHexString } from "ethers";
import probe from "../artifacts/contracts/test/CallProbe.sol/CallProbe.json" with { type: "json" };
import sale from "./saleBuild.mts";

import { testnet } from "./testnet.mts";
import { examples } from "./allocation.mts";
export const fixtures = examples[0];
const hosts = [testnet.rpc, "https://bsc-testnet-dataseed.bnbchain.org"];
const abi = AbiCoder.defaultAbiCoder();
const schema = "blindlaunch-sample-v2";
const runtime = keccak256(probe.deployedBytecode);
const saleRuntime = keccak256(sale.deployedBytecode);
const sizeLimit = 96 * 1024;
export type Inputs = { from: string; handles: string[]; proofs: string[] };
export type Run = Inputs & {
  schema: string;
  chainId: 97;
  block: number;
  blockHash: string;
  probeRuntimeHash: string;
  saleRuntimeHash: string;
  inputHash: string;
  elapsedSeconds: number;
  recordedAt: string;
  mode: "fresh" | "replay";
};
const inputList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length === 3 && v.every((s) => typeof s === "string");
function encode(inputs: Inputs) {
  const { from, handles, proofs } = inputs;
  if (
    !isHexString(from, 20) ||
    !inputList(handles) ||
    !inputList(proofs) ||
    new Set(handles.map((s) => s.toLowerCase())).size !== 3 ||
    !handles.every((h) => isHexString(h, 32)) ||
    !proofs.every((p) => p.length <= 16386 && /^0x(?:[0-9a-f]{2})+$/i.test(p))
  )
    throw Error("BAD_FILE");
  const params = abi.encode(["bytes32[3]", "bytes[3]"], [handles, proofs]);
  const data = concat([probe.bytecode, params]);
  return { data, inputHash: keccak256(concat([from, data])) };
}
export type CheckedInput = { inputs: Inputs; inputHash: string };
export function parseRun(text: string): Inputs {
  return inspectRun(text).inputs;
}
export function inspectRun(text: string): CheckedInput {
  if (text.length > sizeLimit) throw Error("BAD_FILE");
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    throw Error("BAD_FILE");
  }
  if (
    !record ||
    typeof record !== "object" ||
    record.chainId !== 97 ||
    record.schema !== schema ||
    record.saleRuntimeHash !== saleRuntime ||
    record.probeRuntimeHash !== runtime
  )
    throw Error("VERSION");
  const { from, handles, proofs, inputHash } = record;
  const inputs = { from, handles, proofs };
  if (encode(inputs).inputHash !== inputHash) throw Error("BAD_FILE");
  // Do not trust the file's claimed outcome, block or timing. Replay at a new block.
  try {
    getAddress(from);
  } catch {
    throw Error("BAD_FILE");
  }
  return { inputs, inputHash };
}
type Method =
  | "eth_chainId"
  | "eth_getBlockByNumber"
  | "eth_call"
  | "eth_gasPrice"
  | "eth_simulateV1"
  | "eth_estimateGas"
  | "eth_getCode"
  | "eth_getTransactionReceipt";
async function read(
  host: string,
  method: Method,
  params: unknown[],
  signal: AbortSignal,
) {
  const response = await fetch(host, {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(method === "eth_call" ? 28000 : 10000),
    ]),
  });
  if (!response.ok) throw Error("RPC");
  const msg = await response.json();
  if (
    method === "eth_getTransactionReceipt" &&
    msg?.result === null &&
    !msg.error
  )
    throw Error("NO_RECEIPT");
  if (
    method === "eth_call" &&
    msg?.error?.code !== 3 &&
    !/execution reverted/i.test(msg?.error?.message ?? "") &&
    /missing trie node|historical state unavailable|state is not available|state has been pruned/i.test(
      msg?.error?.message ?? "",
    )
  )
    throw Error("HISTORY");
  if (msg?.error || msg?.result == null)
    throw Error(
      msg?.error?.code === 3 ||
        /execution reverted/i.test(msg?.error?.message ?? "")
        ? "CALL_REVERTED"
        : "RPC",
    );
  return msg.result;
}
async function useHost<T>(
  f: (host: string) => Promise<T>,
  signal: AbortSignal,
) {
  // A missing state on the last host must not mask an earlier RPC or integrity error.
  let otherFailure: unknown;
  for (const host of hosts) {
    signal.throwIfAborted();
    try {
      if (Number(await read(host, "eth_chainId", [], signal)) !== testnet.id)
        throw Error("CHAIN");
      return await f(host);
    } catch (e) {
      signal.throwIfAborted();
      if (e instanceof Error && e.message === "HISTORY") {
        if (host === hosts.at(-1) && otherFailure) throw otherFailure;
      } else {
        otherFailure = e ?? Error("RPC");
      }
      if (
        host === hosts.at(-1) ||
        (e instanceof Error &&
          [
            "CALL_REVERTED",
            "RUNTIME",
            "BUDGET",
            "UNKNOWN_SALE",
            "NO_SALE",
          ].includes(e.message))
      )
        throw e;
    }
  }
  throw Error("RPC");
}
export async function availableRPC(signal: AbortSignal) {
  return useHost(async (host) => host, signal);
}
type Header = { number: string; hash: string; timestamp?: string };
type ReadTx = { data: string; from?: string; to?: string; value?: string };
export type Reader = {
  block: number;
  timestamp?: number;
  blockHash: string;
  call: (tx: ReadTx) => Promise<string>;
  estimateGas: (tx: ReadTx) => Promise<unknown>;
  simulateBlock: (calls: ReadTx[], nonceOne: string) => Promise<unknown>;
  gasPrice: () => Promise<unknown>;
  code: (address: string) => Promise<string>;
  receipt: (hash: string) => Promise<unknown>;
};
export type BlockPin = { block: number; blockHash: string };
export async function atBlock<T>(
  signal: AbortSignal,
  work: (reader: Reader) => Promise<T>,
  onConnected?: () => void,
  confirm = false,
  pin?: BlockPin,
) {
  if (
    pin &&
    (!Number.isSafeInteger(pin.block) ||
      pin.block < 1 ||
      !isHexString(pin.blockHash, 32))
  )
    throw Error("BAD_BLOCK");
  const tag = pin ? "0x" + pin.block.toString(16) : "latest";
  return useHost(async (host) => {
    signal.throwIfAborted();
    onConnected?.();
    signal.throwIfAborted();
    const header: Header = await read(
      host,
      "eth_getBlockByNumber",
      [tag, false],
      signal,
    );
    if (
      !/^0x[0-9a-f]+$/i.test(header.number) ||
      !Number.isSafeInteger(Number(header.number)) ||
      !isHexString(header.hash, 32)
    )
      throw Error("RPC");
    if (
      pin &&
      (header.number !== tag ||
        header.hash.toLowerCase() !== pin.blockHash.toLowerCase())
    )
      throw Error("BLOCK_MISMATCH");
    const reader: Reader = {
      block: Number(header.number),
      timestamp:
        typeof header.timestamp === "string" &&
        /^0x[0-9a-f]+$/i.test(header.timestamp) &&
        Number.isSafeInteger(Number(header.timestamp))
          ? Number(header.timestamp)
          : undefined,
      blockHash: header.hash,
      receipt: (hash) =>
        read(host, "eth_getTransactionReceipt", [hash], signal),
      call: (tx) => read(host, "eth_call", [tx, header.number], signal),
      estimateGas: (tx) =>
        read(host, "eth_estimateGas", [tx, header.number], signal),
      // The public sample bidder first creates its sale at nonce 1.
      simulateBlock: (calls, nonceOne) =>
        read(
          host,
          "eth_simulateV1",
          [
            {
              blockStateCalls: [
                {
                  calls,
                  stateOverrides: { [nonceOne]: { nonce: "0x1" } },
                },
              ],
              validation: false,
            },
            header.number,
          ],
          signal,
        ),
      gasPrice: () => read(host, "eth_gasPrice", [], signal),
      code: (address) =>
        read(host, "eth_getCode", [address, header.number], signal),
    };
    const output = await work(reader);
    signal.throwIfAborted();
    if (confirm || pin) {
      const pinned: Header = await read(
        host,
        "eth_getBlockByNumber",
        [header.number, false],
        signal,
      );
      if (pinned.hash !== header.hash || pinned.number !== header.number)
        throw Error("REORG");
    }
    signal.throwIfAborted();
    return output;
  }, signal);
}
function prepare(inputs: Inputs) {
  const { data, inputHash } = encode(inputs);
  return { tx: { from: getAddress(inputs.from), data }, inputHash };
}
export async function checkRound(
  inputs: Inputs,
  mode: Run["mode"],
  start: number,
  signal: AbortSignal,
  onConnected?: () => void,
): Promise<Run> {
  const { tx, inputHash } = prepare(inputs);
  const snapshot = await atBlock(
    signal,
    async (reader) => {
      if ((await reader.call(tx)) !== probe.deployedBytecode)
        throw Error("RUNTIME");
      return { block: reader.block, blockHash: reader.blockHash };
    },
    onConnected,
    true,
  );
  return {
    schema,
    chainId: 97,
    mode,
    ...snapshot,
    recordedAt: new Date().toISOString(),
    elapsedSeconds: Math.round((performance.now() - start) / 100) / 10,
    from: tx.from,
    handles: inputs.handles,
    proofs: inputs.proofs,
    inputHash,
    probeRuntimeHash: runtime,
    saleRuntimeHash: saleRuntime,
  };
}

export function preparePair(a: Inputs, b: Inputs) {
  const start = performance.now();
  const first = prepare(a),
    second = prepare(b);
  if (
    first.tx.from !== second.tx.from ||
    new Set([...a.handles, ...b.handles].map((x) => x.toLowerCase())).size !== 6
  )
    throw Error("PAIR");
  return async (reader: Reader) => {
    const both = await Promise.all([
      reader.call(first.tx),
      reader.call(second.tx),
    ]);
    if (both.some((result) => result !== probe.deployedBytecode))
      throw Error("RUNTIME");
    return {
      schema: "blindlaunch-pair-v1",
      chainId: 97,
      block: reader.block,
      blockHash: reader.blockHash,
      recordedAt: new Date().toISOString(),
      elapsedSeconds: Math.round((performance.now() - start) / 100) / 10,
      from: first.tx.from,
      inputs: [first.inputHash, second.inputHash],
      saleRuntimeHash: saleRuntime,
      probeRuntimeHash: runtime,
      scope:
        "Two isolated eth_call simulations. Execution and ACL checks only. No plaintext decrypted or transaction sent.",
    };
  };
}

export async function checkPair(a: Inputs, b: Inputs, signal: AbortSignal) {
  return atBlock(signal, preparePair(a, b), undefined, true);
}
