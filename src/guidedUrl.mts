import type { GuidedReference } from "./guidedReplay.mts";

export const rehearsalQuery = "?view=rehearsal";

// Only built-in example identifiers and a block pin belong in a shared URL.
export function guidedLink({
  sampleBid,
  block,
  blockHash,
  inputHash,
}: GuidedReference) {
  return (
    rehearsalQuery +
    "#sample1/97/" +
    [sampleBid, block, blockHash.slice(2), inputHash.slice(2)].join("/")
  );
}
