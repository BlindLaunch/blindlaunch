// Integer specification, independent of the FHE runtime. See docs/verification.md.
import assert from "node:assert/strict";
import { supply } from "../src/allocation.mts";
import { readFile } from "node:fs/promises";
import { keccak256 } from "ethers";

const artifact = JSON.parse(
  await readFile(
    new URL(
      "../artifacts/contracts/BlindLaunch.sol/BlindLaunch.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const source = await readFile(
  new URL("../contracts/BlindLaunch.sol", import.meta.url),
  "utf8",
);
assert.equal(Number(source.match(/constant SUPPLY = (\d+);/)[1]), supply);
assert.equal(supply % 3, 0);

// For x <= y <= z, the two smallest requests alone fix the cap. Once those
// two fills are known, the last fill is min(z,cap) for every z >= y.
let pairs = 0,
  ordered = 0;
for (let x = 0; x <= supply; x++)
  for (let y = x; y <= supply; y++) {
    const left = supply - Math.min(x, supply / 3);
    const cap = Math.max(left >> 1, left - Math.min(y, left));
    // Independent specification: iteratively remove a fully satisfied bid.
    let expected;
    if (3 * x > supply) expected = Math.floor(supply / 3);
    else if (2 * y > supply - x) expected = Math.floor((supply - x) / 2);
    else expected = supply - x - y;
    if (cap !== expected || cap < 0 || cap > supply)
      throw Error("Cap mismatch " + [x, y]);
    // Every receipt is min(bid,cap). Total issuance and unfilled demand
    // are piecewise linear in z. Check both ends of each interval.
    const first = Math.min(x, cap) + Math.min(y, cap);
    for (const z of [y, Math.max(y, cap), supply]) {
      const issued = first + Math.min(z, cap);
      const demand = x + y + z;
      if (
        issued > Math.min(supply, demand) ||
        issued < Math.min(supply, demand) - (demand > supply ? 1 : 0)
      )
        throw Error("Supply mismatch " + [x, y, z]);
    }
    pairs++;
    // z=y has 1 or 3 permutations. Each z>y has 3 or 6.
    ordered += x === y ? 1 + 3 * (supply - y) : 3 + 6 * (supply - y);
  }
assert.equal(ordered, (supply + 1) ** 3);
console.log(
  JSON.stringify(
    {
      model: "integer settlement, all capped bids including absent seats",
      supply,
      sortedPairsChecked: pairs,
      orderedTriplesCovered: ordered,
      runtimeHash: keccak256(artifact.deployedBytecode),
      scope:
        "Mathematical model only. No claim of bytecode equivalence, confidentiality proof or audit.",
    },
    null,
    2,
  ),
);
