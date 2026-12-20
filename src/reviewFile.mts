import saved from "../fixtures/trace.json" with { type: "json" };
import sample from "./standardSample.mts";
import { stages, operations } from "./traceKeys.mts";
import type { runReview } from "./trace.mts";
import type { BlockPin } from "./replay.mts";

export type Reports = Awaited<ReturnType<typeof runReview>>;
export type ReviewTarget = BlockPin & { readings: number[][] };
export const maxReviewSize = 16 * 1024;
const schema = "blindlaunch-review-v1";

export function encodeReview({ pair, trace }: Reports) {
  return JSON.stringify({ schema, pair, trace }, null, 2);
}

function check(valid: unknown): asserts valid {
  if (!valid) throw Error("INVALID_REPORT");
}

// Keep only a block pin and the 16 expected readings. Never use imported RPC
// URLs, calldata, names, dates or claims of a successful verification.
export function readReview(text: string): ReviewTarget {
  check(text.length <= maxReviewSize);
  const file = JSON.parse(text);
  const standalone = file?.schema === saved.schema;
  const trace = standalone ? file : file?.trace;
  check(
    trace?.schema === saved.schema &&
      trace.chainId === 97 &&
      trace.saleRuntimeHash === saved.saleRuntimeHash &&
      trace.traceCreationHash === saved.traceCreationHash &&
      trace.from === saved.from &&
      Number.isSafeInteger(trace.block) &&
      trace.block > 0 &&
      typeof trace.blockHash === "string" &&
      /^0x[0-9a-fA-F]{64}$/.test(trace.blockHash) &&
      Array.isArray(trace.rounds) &&
      trace.rounds.length === 2,
  );
  const { block, blockHash } = trace;

  if (!standalone) {
    // Early CLI archives included the build commit instead of an envelope version.
    check(
      file.schema === schema ||
        (file.schema === undefined &&
          typeof file.commit === "string" &&
          /^[0-9a-f]{40}$/.test(file.commit)),
    );
    const pair = file.pair;
    check(
      pair?.schema === "blindlaunch-pair-v1" &&
        pair.chainId === 97 &&
        pair.from === trace.from &&
        pair.block === block &&
        pair.blockHash === blockHash &&
        pair.saleRuntimeHash === trace.saleRuntimeHash &&
        pair.probeRuntimeHash === sample.probeRuntimeHash &&
        Array.isArray(pair.inputs) &&
        pair.inputs.length === 2 &&
        saved.rounds.every((r, i) => pair.inputs[i] === r.inputHash),
    );
  }

  const readings = saved.rounds.map((expected, i) => {
    const r = trace.rounds[i];
    check(
      r?.inputHash === expected.inputHash &&
        r.callHash === expected.callHash &&
        stages.every((stage) => r.fields?.[stage] === expected.fields[stage]),
    );
    const gas = operations.map((key) => r.gas?.[key]);
    check(
      gas.every((n) => Number.isSafeInteger(n) && n > 0) &&
        Number.isSafeInteger(r.sum) &&
        gas.reduce((total, n) => total + n, 0) === r.sum,
    );
    return gas as number[];
  });
  return { block, blockHash, readings };
}

export function countReadings(
  target: ReviewTarget,
  rounds: Reports["trace"]["rounds"],
) {
  return rounds.reduce(
    (sum, r, i) =>
      sum +
      operations.filter((op, j) => r.gas[op] === target.readings[i][j]).length,
    0,
  );
}
