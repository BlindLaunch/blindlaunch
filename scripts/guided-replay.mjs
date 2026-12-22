import { rehearseGuided } from "../src/guidedReplay.mts";
import samples from "../fixtures/guided.json" with { type: "json" };

const [input] = process.argv.slice(2);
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
