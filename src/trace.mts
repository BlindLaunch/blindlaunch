import { AbiCoder, concat, isHexString, keccak256 } from "ethers";
import trace from "../artifacts/contracts/test/RoundTrace.sol/RoundTrace.json" with { type: "json" };
import sale from "./saleBuild.mts";
import first from "./standardSample.mts";
import second from "../fixtures/comparison.json" with { type: "json" };
import { atBlock, parseRun, preparePair, type Reader } from "./replay.mts";

import { countReadings, type ReviewTarget } from "./reviewFile.mts";
import { stages, operations } from "./traceKeys.mts";
const abi = AbiCoder.defaultAbiCoder();
const runtimeHash = keccak256(sale.deployedBytecode);
const meterHash = keccak256(trace.bytecode);
export type TraceReport = Awaited<ReturnType<typeof runTrace>>;

function prepare(sample: typeof first) {
  const { from, handles, proofs } = parseRun(JSON.stringify(sample));
  const params = abi.encode(["bytes32[3]", "bytes[3]"], [handles, proofs]);
  const data = concat([trace.bytecode, params]);
  return {
    tx: { from, data },
    handles,
    digest: keccak256(params),
    callHash: keccak256(concat([from, data])),
    inputHash: sample.inputHash,
  };
}

export function decodeTrace(result: string, expected: string) {
  const layout = ["uint32", "bytes32", "bytes32", "uint256[3]", "uint256[8]"];
  if (!isHexString(result, 14 * 32)) throw Error("TRACE_FORMAT");
  const decoded = abi.decode(layout, result);
  const [version, runtime, digest, checks, counts] = decoded;
  if (
    abi.encode(layout, decoded) !== result.toLowerCase() ||
    version !== 0x424c0001n ||
    runtime !== runtimeHash ||
    digest !== expected
  )
    throw Error("TRACE_IDENTITY");
  if ([6n, 6n, 12n].some((needed, i) => checks[i] !== needed))
    throw Error("TRACE_ACCESS");
  const gas = Array.from(counts as bigint[], Number);
  const sum = gas.reduce((total, n) => total + n, 0);
  if (
    !Number.isSafeInteger(sum) ||
    !gas.every((value) => Number.isSafeInteger(value) && value > 0)
  )
    throw Error("TRACE_GAS");
  return {
    fields: Object.fromEntries(
      stages.map((stage, i) => [stage, Number(checks[i])]),
    ),
    gas: Object.fromEntries(operations.map((key, i) => [key, gas[i]])),
    sum,
  };
}

function prepareTrace() {
  const runs = [prepare(first), prepare(second)];
  if (
    runs[0].tx.from !== runs[1].tx.from ||
    new Set(runs.flatMap((r) => r.handles.map((h) => h.toLowerCase()))).size !==
      6
  )
    throw Error("PAIR");
  return async (reader: Reader) => {
    const rounds = await Promise.all(
      runs.map(async ({ tx, digest, inputHash, callHash }) => ({
        inputHash,
        callHash,
        ...decodeTrace(await reader.call(tx), digest),
      })),
    );
    return {
      schema: "blindlaunch-trace-v1" as const,
      chainId: 97,
      block: reader.block,
      blockHash: reader.blockHash,
      recordedAt: new Date().toISOString(),
      saleRuntimeHash: runtimeHash,
      traceCreationHash: meterHash,
      from: runs[0].tx.from,
      rounds,
      scope:
        "Two isolated eth_call executions. Field counts repeat handles across stages. Each check covers holder, sale, both peers and public access. Gas deltas measure selected EVM operations inside one call per round, including wrapper calls and warm state. No fee quote, private amounts, decryption or transactions.",
    };
  };
}

export async function runTrace(signal: AbortSignal) {
  return atBlock(signal, prepareTrace(), undefined, true);
}

export type ReviewStep = "connecting" | "claims" | "meter" | "confirm";
export type ReviewProgress = {
  step: ReviewStep;
  block?: number;
  fallbackFrom?: number;
};

export async function runReview(
  signal: AbortSignal,
  progress?: (update: ReviewProgress) => void,
  target?: ReviewTarget,
) {
  signal.throwIfAborted();
  const probe = preparePair(
    parseRun(JSON.stringify(first)),
    parseRun(JSON.stringify(second)),
  );
  const measure = prepareTrace();
  // Keep both reports inside a single attempt. A new provider must repeat all four calls.
  const reports = await atBlock(
    signal,
    async (reader) => {
      const { block } = reader;
      progress?.({ step: "claims", block });
      signal.throwIfAborted();
      const pair = await probe(reader);
      signal.throwIfAborted();
      progress?.({ step: "meter", block });
      signal.throwIfAborted();
      const trace = await measure(reader);
      signal.throwIfAborted();
      progress?.({ step: "confirm", block });
      return { pair, trace };
    },
    () => progress?.({ step: "connecting", block: target?.block }),
    true,
    target,
  );
  if (target && countReadings(target, reports.trace.rounds) !== 16)
    throw Error("GAS_MISMATCH");
  return reports;
}

// Only the explicit combined action allows a second, independent comparison.
// runReview with a target (including the CLI) always stays pinned.
export async function checkReport(
  signal: AbortSignal,
  progress: (update: ReviewProgress) => void,
  target: ReviewTarget,
) {
  try {
    return {
      reports: await runReview(signal, progress, target),
      mode: "original" as const,
    };
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof Error && error.message === "HISTORY")) throw error;
  }
  const reports = await runReview(signal, (p) =>
    progress({ ...p, fallbackFrom: target.block }),
  );
  return { reports, mode: "fallback" as const };
}
