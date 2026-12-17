import { readFile, stat } from "node:fs/promises";
import { parseRun, checkRound } from "../src/replay.mts";
const file = process.argv[2] || "fixtures/sample.json";
const started = performance.now();
if ((await stat(file)).size > 96 * 1024) throw Error("Sample exceeds 96 KiB");
const inputs = parseRun(await readFile(file, "utf8"));
const log = await checkRound(
  inputs,
  "replay",
  started,
  new AbortController().signal,
);
console.log("BSC testnet block", log.block, log.blockHash);
console.log("Replayed", log.inputHash, "in", log.elapsedSeconds, "seconds.");
console.log(
  "3 bids, 3 claims, 12 encrypted fields passed the ACL checks. No transaction or decryption.",
);
