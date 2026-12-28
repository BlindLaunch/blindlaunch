import { AbiCoder, concat, formatEther, getAddress } from "ethers";
import references from "../fixtures/bsc97-150929935.json" with { type: "json" };
import threeReferences from "../fixtures/bsc97-150948513.json" with { type: "json" };
import probe from "../artifacts/contracts/test/ReceiptAccessProbe.sol/ReceiptAccessProbe.json" with { type: "json" };
import { parseJournals, verifyJournal } from "./journal.mts";
import type { Reader } from "./replay.mts";

// Only public references ship with the app. Never take the featured round
// from URL parameters, browser storage, or an uploaded file.
export const publishedRound = parseJournals([JSON.stringify(references)]);
export const threeWalletRound = parseJournals([
  JSON.stringify(threeReferences),
]);
export type PublishedView = "proof" | "three";
export type WalletPair = {
  seat: number;
  account: string;
  bid: string;
  claim: string;
};

export async function verifyPublishedRound(
  reader: Reader,
  progress: (checked: number) => void,
  view: PublishedView = "proof",
) {
  const three = view === "three";
  const expected = three ? 3 : 1;
  const senders = new Map<string, string>();
  let fees: bigint | undefined = 0n;
  const quantity = (value: unknown): value is string =>
    typeof value === "string" && /^0x[0-9a-f]{1,64}$/i.test(value);
  const report = await verifyJournal(
    three ? threeWalletRound : publishedRound,
    {
      ...reader,
      async receipt(hash) {
        const receipt = (await reader.receipt(hash)) as {
          from: string;
          gasUsed?: string;
          effectiveGasPrice?: string;
        };
        senders.set(hash, getAddress(receipt.from));
        const { gasUsed, effectiveGasPrice } = receipt;
        // Some nodes omit gas prices. Never substitute a saved estimate.
        if (
          fees !== undefined &&
          quantity(gasUsed) &&
          quantity(effectiveGasPrice)
        )
          fees += BigInt(gasUsed) * BigInt(effectiveGasPrice);
        else fees = undefined;
        return receipt;
      },
    },
    progress,
  );
  if (
    !report.complete ||
    report.guided !== !three ||
    report.participants !== expected ||
    report.claims !== expected ||
    new Set(senders.values()).size !== expected ||
    report.transactions.map((tx) => tx.action).join() !==
      (three
        ? "deploy,join,join,join,settle,claim,claim,claim"
        : "deploy,join,settle,claim")
  )
    throw Error("STATE");
  let pairs: WalletPair[] | undefined;
  if (three) {
    // Match by the seat verified from events and contract state. A wallet
    // can claim in a different order from the one in which it bid.
    pairs = [1, 2, 3].map((seat) => {
      const tx = (action: "join" | "claim") =>
        report.transactions.find(
          (row) => row.action === action && report.seats[row.hash] === seat,
        )?.hash;
      const bid = tx("join");
      const claim = tx("claim");
      const account = bid && senders.get(bid);
      if (!bid || !claim || !account || account !== senders.get(claim))
        throw Error("STATE");
      return { seat, account, bid, claim };
    });
    // The node runs the read-only constructor at the pinned block. A revert or
    // unexpected response must not produce a successful permissions badge.
    const data = concat([
      probe.bytecode,
      AbiCoder.defaultAbiCoder().encode(["address"], [report.address]),
    ]);
    if ((await reader.call({ data })) !== probe.deployedBytecode)
      throw Error("ACCESS");
  }
  return {
    ...report,
    pairs,
    accessChecked: three,
    fee: fees === undefined ? undefined : formatEther(fees),
  };
}
