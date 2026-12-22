import { readFile, stat } from "node:fs/promises";
import {
  rehearseGuided,
  readRehearsal,
  rehearsalLimit,
  runBrowserSample,
} from "../src/guidedReplay.mts";
import samples from "../fixtures/guided.json" with { type: "json" };

const [input, path, option, ...extra] = process.argv.slice(2);
if (input === "--file") {
  if (!path || (option && option !== "--latest") || extra.length)
    throw Error("Use --file report.json [--latest].");
  const info = await stat(path);
  if (!info.isFile() || info.size > rehearsalLimit) throw Error("REFERENCE");
  const ref = readRehearsal(await readFile(path, "utf8"));
  const original = option !== "--latest";
  const signal = AbortSignal.timeout(40000);
  try {
    const result =
      "sampleBid" in ref
        ? await rehearseGuided(ref.sampleBid, signal, original ? ref : undefined)
        : await runBrowserSample(ref, signal, original ? ref : undefined);
    console.error(
      original
        ? "Original block replay passed."
        : "New simulation passed at the latest block. The original block was not checked.",
    );
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    if (!original || error.message !== "HISTORY") throw error;
    console.error(
      `Block ${ref.block} is no longer available on these nodes. Add --latest for a separate simulation using the same input. The original block remains unverified.`,
    );
    process.exitCode = 1;
  }
} else {
  if (path !== undefined)
    throw Error("Choose one preset or use --file report.json.");
  const selected = input
    ? samples.filter((s) => String(s.bid) === input)
    : samples;
  if (!selected.length) throw Error("Choose 900, 1800 or 3000.");
  for (const { bid } of selected) {
    console.log(
      JSON.stringify(
        await rehearseGuided(bid, AbortSignal.timeout(40000)),
        null,
        2,
      ),
    );
  }
}
