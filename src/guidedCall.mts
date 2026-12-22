import { AbiCoder, concat, getAddress, isHexString, keccak256 } from "ethers";
import probe from "../artifacts/contracts/test/GuidedCallProbe.sol/GuidedCallProbe.json" with { type: "json" };
import { atBlock, type BlockPin } from "./replay.mts";

export const probeRuntimeHash = keccak256(probe.deployedBytecode);

// The bundled example and the browser check execute the same constructor.
// The caller controls only the input. No externally supplied bytecode or RPC.
export async function simulateGuided(
  input: { from: string; handle: string; proof: string; inputHash?: string },
  signal: AbortSignal,
  pin?: BlockPin,
) {
  signal.throwIfAborted();
  const { handle, proof } = input;
  if (!isHexString(handle, 32) || !isHexString(proof, true) || proof === "0x")
    throw Error("PROOF");
  const from = getAddress(input.from);
  const args = AbiCoder.defaultAbiCoder().encode(
    ["bytes32", "bytes"],
    [handle, proof],
  );
  const data = concat([probe.bytecode, args]);
  const inputHash = keccak256(concat([from, data]));
  if (input.inputHash !== undefined && inputHash !== input.inputHash)
    throw Error("SAMPLE");
  return atBlock(
    signal,
    async (reader) => {
      const output = await reader.call({ from, data, value: "0x0" });
      if (output !== probe.deployedBytecode) throw Error("RUNTIME");
      return { block: reader.block, blockHash: reader.blockHash, inputHash };
    },
    undefined,
    true,
    pin,
  );
}
