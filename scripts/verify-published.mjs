import { atBlock } from "../src/replay.mts";
import { verifyPublishedRound } from "../src/publishedRound.mts";

// Use the same pinned-block reader and receipt permission checks as the website.
const report = await atBlock(
  AbortSignal.timeout(60000),
  (reader) =>
    verifyPublishedRound(
      reader,
      (n) => {
        if (n) console.error(`Checked ${n}/8 transaction receipts`);
      },
      "three",
    ),
  undefined,
  true,
);
console.log(JSON.stringify({ chainId: 97, ...report }, null, 2));
