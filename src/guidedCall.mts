import { AbiCoder, concat, getAddress, isHexString, keccak256 } from "ethers";
import probe from "../artifacts/contracts/test/GuidedCallProbe.sol/GuidedCallProbe.json" with { type: "json" };
import { atBlock, type BlockPin } from "./replay.mts";

export const probeRuntimeHash = keccak256(probe.deployedBytecode);

export type GuidedInput = {
  from: string;
  handle: string;
  proof: string;
  inputHash?: string;
};

// Always reconstruct the call with the local constructor, including offline
// validation of browser exports. Never read a target, RPC or bytecode from JSON.
export function encodeGuided(input: GuidedInput) {
  const { handle, proof } = input;
  if (
    !isHexString(input.from, 20) ||
    !isHexString(handle, 32) ||
    !isHexString(proof, true) ||
    proof === "0x" ||
    proof.length > 16386
  )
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
  return { from, data, inputHash };
}

export async function simulateGuided(
  input: GuidedInput,
  signal: AbortSignal,
  pin?: BlockPin,
) {
  signal.throwIfAborted();
  const { from, data, inputHash } = encodeGuided(input);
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
