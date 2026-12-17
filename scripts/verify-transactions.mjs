import { readFile, stat } from "node:fs/promises";
import { parseJournals, verifyJournal } from "../src/journal.mts";
import { atBlock } from "../src/replay.mts";
const paths = process.argv.slice(2);
if (!paths.length || paths.length > 8)
  throw Error(
    "Usage: npm run verify:transactions -- file1.json [file2.json ...]",
  );
const texts = [];
for (const path of paths) {
  const meta = await stat(path);
  if (!meta.isFile() || meta.size > 32768)
    throw Error("Use transaction JSON files up to 32 KiB each");
  texts.push(await readFile(path, "utf8"));
}
const bundle = parseJournals(texts);
const report = await atBlock(
  new AbortController().signal,
  (r) => verifyJournal(bundle, r),
  undefined,
  true,
);
console.log(JSON.stringify({ chainId: 97, ...report }, null, 2));
if (!report.complete) process.exitCode = 2;
