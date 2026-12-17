import { inspectRound } from "../src/publicRound.mts";
if (!process.argv[2]) throw Error("Usage: npm run inspect:round -- 0x...");
console.log(
  JSON.stringify(
    await inspectRound(process.argv[2], new AbortController().signal),
    null,
    2,
  ),
);
