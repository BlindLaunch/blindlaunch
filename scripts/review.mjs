import { readFile, stat } from "node:fs/promises";
import { readReview, encodeReview, maxReviewSize } from "../src/reviewFile.mts";
import { runReview } from "../src/trace.mts";

const [, , file, ...rest] = process.argv;
if (rest.length) throw Error("Usage: node scripts/review.mjs [report.json]");
let target;
if (file) {
  const info = await stat(file);
  if (!info.isFile() || info.size > maxReviewSize)
    throw Error("INVALID_REPORT");
  target = readReview(await readFile(file, "utf8"));
}
const reports = await runReview(AbortSignal.timeout(60000), undefined, target);
console.log(encodeReview(reports));
