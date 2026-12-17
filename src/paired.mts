import { checkPair, parseRun } from "./replay.mts";
import first from "./standardSample.mts";
import second from "../fixtures/comparison.json" with { type: "json" };
export const runComparison = (signal: AbortSignal) =>
  checkPair(
    parseRun(JSON.stringify(first)),
    parseRun(JSON.stringify(second)),
    signal,
  );
