import { runTrace } from "../src/trace.mts";
console.log(
  JSON.stringify(await runTrace(new AbortController().signal), null, 2),
);
