import { AbiCoder, concat, getAddress, keccak256 } from "ethers";
import probe from "../artifacts/contracts/test/GuidedCallProbe.sol/GuidedCallProbe.json" with { type: "json" };
import samples from "../fixtures/guided.json" with { type: "json" };
import { atBlock } from "./replay.mts";
import guided from "./guidedBuild.mts";

export type GuidedReport = Awaited<ReturnType<typeof rehearseGuided>>;

// Each input is a public fixture. Neither the wallet nor a bid typed by the
// visitor contributes to calldata. The amount is a label, not a decrypted value.
export async function rehearseGuided(bid: number, signal: AbortSignal) {
  signal.throwIfAborted();
  const sample = samples.find((s) => s.bid === bid);
  if (!sample) throw Error("SAMPLE");
  const { handle, proof } = sample;
  const from = getAddress(sample.from);
  const args = AbiCoder.defaultAbiCoder().encode(
    ["bytes32", "bytes"],
    [handle, proof],
  );
  const data = concat([probe.bytecode, args]);
  const inputHash = keccak256(concat([from, data]));
  if (inputHash !== sample.inputHash) throw Error("SAMPLE");
  return atBlock(
    signal,
    async (reader) => {
      const output = await reader.call({ from, data, value: "0x0" });
      if (output !== probe.deployedBytecode) throw Error("RUNTIME");
      return {
        schema: "blindlaunch-guided-v1",
        chainId: 97,
        block: reader.block,
        blockHash: reader.blockHash,
        sampleBid: bid,
        inputHash,
        probeRuntimeHash: keccak256(probe.deployedBytecode),
        saleRuntimeHash: keccak256(guided.deployedBytecode),
        checkedAccess: {
          fields: ["bid", "allocation", "refund", "credits"],
          granted: ["holder", "sale"],
          noGrant: ["exampleSeat1", "exampleSeat2"],
          publicDecryption: false,
        },
        scope:
          "One read-only simulation with a bundled input. The probe checked the last seat, settlement, claim and permissions on four fields. No deployment, transaction or decryption. The sample label and local amounts are not verified by the replay.",
      };
    },
    undefined,
    true,
  );
}
