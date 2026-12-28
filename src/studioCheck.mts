import { ContractFactory } from "ethers";
import { atBlock, type Reader } from "./replay.mts";
import sample from "../fixtures/studio.json" with { type: "json" };
import probe from "../artifacts/contracts/test/StudioProbe.sol/StudioProbe.json" with { type: "json" };
import sale from "../artifacts/contracts/StudioSale.sol/StudioSale.json" with { type: "json" };

// Both creation calls are discarded. Only the built-in public sample is sent.
export async function simulateStudio(reader: Pick<Reader, "block" | "call">) {
  const init = await new ContractFactory(
    sale.abi,
    sale.bytecode,
  ).getDeployTransaction("ORBIT", 8000, 2, 8, 60);
  const batch = await new ContractFactory(
    probe.abi,
    probe.bytecode,
  ).getDeployTransaction(sample.handles, sample.proofs);
  const run = (data: string) => reader.call({ from: sample.from, data });
  if ((await run(init.data!)) !== sale.deployedBytecode)
    throw Error("CONSTRUCTOR");
  if ((await run(batch.data!)) !== probe.deployedBytecode) throw Error("BATCH");
  return reader.block;
}
export function checkStudio(signal: AbortSignal) {
  return atBlock(signal, simulateStudio, undefined, true);
}
