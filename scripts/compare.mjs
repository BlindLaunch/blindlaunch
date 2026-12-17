import { runComparison } from "../src/paired.mts";
const result = await runComparison(new AbortController().signal);
console.log(JSON.stringify(result, null, 2));
