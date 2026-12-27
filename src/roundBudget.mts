import {
  formatEther,
  formatUnits,
  getAddress,
  getCreateAddress,
  Interface,
  parseEther,
} from "ethers";
import samples from "../fixtures/guided.json" with { type: "json" };
import guided from "./guidedBuild.mts";
import { encodeGuided } from "./guidedCall.mts";
import { atBlock, type BlockPin } from "./replay.mts";
import type { walletQuote } from "./deployment.mts";

const abi = new Interface(guided.abi);
const sample = samples.find((s) => s.bid === 1800)!;
const from = getCreateAddress({ from: sample.from, nonce: 0 });
const sale = getCreateAddress({ from, nonce: 1 });
const actions = ["deploy", "join", "settle", "claim"] as const;

// Reuse the guided probe's public proof. In the probe the constructor is the
// bidder and its first CREATE uses nonce 1. Here each call pays its own gas.
function calls() {
  encodeGuided(sample);
  return actions.map((action) =>
    action === "deploy"
      ? { from, data: guided.bytecode, value: "0x0" }
      : {
          from,
          to: sale,
          value: "0x0",
          data: abi.encodeFunctionData(
            action,
            action === "join" ? [sample.handle, sample.proof] : [],
          ),
        },
  );
}

type Log = { address: string; topics: string[]; data: string };
type Row = {
  status: string;
  gasUsed: string;
  returnData: string;
  logs: Log[];
  error?: unknown;
};
const event = (name: string, args: unknown[]) =>
  abi.encodeEventLog(abi.getEvent(name)!, args);
const expectedEvents = [
  [1, 2].map((nonce) =>
    event("Joined", [getCreateAddress({ from: sale, nonce }), nonce - 1]),
  ),
  [event("Joined", [from, 2])],
  [event("Settled", [])],
  [event("Claimed", [from])],
];
function gas(raw: unknown) {
  if (
    typeof raw !== "string" ||
    !/^0x[0-9a-f]{1,16}$/i.test(raw) ||
    BigInt(raw) === 0n
  )
    throw Error("BUDGET");
  return BigInt(raw);
}

function verifyRow(row: Row, index: number) {
  if (row?.status !== "0x1" || row.error || !Array.isArray(row.logs))
    throw Error("BUDGET");
  if (index === 0 && row.returnData !== guided.deployedBytecode)
    throw Error("RUNTIME");
  if (index !== 0 && row.returnData !== "0x") throw Error("BUDGET");
  const logs = row.logs.filter((l) => getAddress(l.address) === sale);
  // Compare exact emitted data for all three seats, settlement and claim.
  const expected = expectedEvents[index];
  if (
    logs.length !== expected.length ||
    logs.some(
      ({ data, topics }, i) =>
        data !== expected[i].data ||
        !Array.isArray(topics) ||
        topics.length !== expected[i].topics.length ||
        topics.some((v, j) => v !== expected[i].topics[j]),
    )
  )
    throw Error("BUDGET");
  const units = gas(row.gasUsed);
  if (units < 21000n || units > BigInt(Number.MAX_SAFE_INTEGER))
    throw Error("BUDGET");
  return units;
}

function checkSimulation(raw: unknown, pin: BlockPin) {
  if (!Array.isArray(raw) || raw.length !== 1) throw Error("BUDGET");
  const block = raw[0];
  if (
    block?.parentHash !== pin.blockHash ||
    gas(block.number) !== BigInt(pin.block) + 1n ||
    !Array.isArray(block.calls) ||
    block.calls.length !== actions.length
  )
    throw Error("BUDGET");
  return (block.calls as Row[]).map(verifyRow);
}

export type RoundBudget = Awaited<ReturnType<typeof estimateGuidedRound>>;

// All public requests are identical with and without a connected account.
// A wallet quote replaces only the deployment cost and gas price, locally.
export async function estimateGuidedRound(
  signal: AbortSignal,
  quote?: ReturnType<typeof walletQuote>,
) {
  const request = calls();
  const sampleRun = await atBlock(
    signal,
    async (reader) => {
      const [response, price] = await Promise.all([
        reader.simulateBlock(request, from),
        reader.gasPrice(),
      ]);
      return {
        units: checkSimulation(response, reader),
        price: gas(price),
        block: reader.block,
      };
    },
    undefined,
    true,
  );
  const price = quote?.weiPerGas ?? sampleRun.price;
  const fees = sampleRun.units.map((units, i) =>
    i === 0 && quote ? parseEther(quote.fee) : units * price,
  );
  const total = fees.reduce((a, b) => a + b, 0n);
  const gap = quote ? total - parseEther(quote.balance) : 0n;
  return {
    block: sampleRun.block,
    gwei: formatUnits(price, 9),
    fee: formatEther(total),
    shortfall: gap > 0n ? formatEther(gap) : undefined,
    steps: actions.map((action, i) => ({ action, fee: formatEther(fees[i]) })),
  };
}
