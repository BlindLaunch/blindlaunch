// Minimal, deterministic mock of the four simulated transaction results.
import { getCreateAddress, Interface } from "ethers";
import samples from "../fixtures/guided.json" with { type: "json" };
import guided from "../src/guidedBuild.mts";

export function simulatedBlock(parentHash) {
  const from = getCreateAddress({ from: samples[1].from, nonce: 0 });
  const address = getCreateAddress({ from, nonce: 1 });
  const abi = new Interface(guided.abi);
  const log = (name, ...args) => ({
    address,
    ...abi.encodeEventLog(abi.getEvent(name), args),
  });
  const row = (gasUsed, logs, returnData = "0x") => ({
    status: "0x1",
    gasUsed: "0x" + gasUsed.toString(16),
    logs,
    returnData,
  });
  return [
    {
      parentHash,
      number: "0x43",
      calls: [
        row(
          1521970,
          [
            log("Joined", getCreateAddress({ from: address, nonce: 1 }), 0),
            log("Joined", getCreateAddress({ from: address, nonce: 2 }), 1),
          ],
          guided.deployedBytecode,
        ),
        row(488248, [log("Joined", from, 2)]),
        row(313804, [log("Settled")]),
        row(333615, [log("Claimed", from)]),
      ],
    },
  ];
}
