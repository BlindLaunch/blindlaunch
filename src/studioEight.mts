import {
  ContractFactory,
  Interface,
  ZeroAddress,
  getAddress,
  getCreateAddress,
  isHexString,
} from "ethers";
import sale from "../artifacts/contracts/StudioSale.sol/StudioSale.json" with { type: "json" };
import token from "../artifacts/contracts/StudioSale.sol/RoundAsset.json" with { type: "json" };
import sample from "../fixtures/studio-eight.json" with { type: "json" };
import { atBlock, type Reader } from "./replay.mts";
const abi = new Interface(sale.abi),
  coin = new Interface(token.abi);
const { from, handles, proofs } = sample;
const addr = (n: number) => getCreateAddress({ from, nonce: n });
const contract = addr(1),
  usd = getCreateAddress({ from: contract, nonce: 1 }),
  issued = getCreateAddress({ from: contract, nonce: 2 });
const buyers = handles.map((_, i) => addr(i + 2));
type Log = { address: string; topics: string[]; data: string };
type Row = {
  status: string;
  error?: unknown;
  logs: Log[];
  returnData: string;
  gasUsed: string;
};
export async function eightCalls() {
  if (handles.length !== 8 || proofs.length !== 8) throw Error("SAMPLE");
  const init = await new ContractFactory(
    sale.abi,
    sale.bytecode,
  ).getDeployTransaction("ORBIT", 8000, 2, 8, 60);
  return [
    { from, data: init.data!, value: "0x0" },
    ...buyers.map((buyer, i) => ({
      from: buyer,
      to: contract,
      value: "0x0",
      data: abi.encodeFunctionData("join", [handles[i], proofs[i]]),
    })),
    ...Array.from({ length: 4 }, () => ({
      from,
      to: contract,
      value: "0x0",
      data: abi.encodeFunctionData("settle"),
    })),
  ];
}
function saleEvents(index: number) {
  const event = (name: string, params: unknown[]) =>
    abi.encodeEventLog(abi.getEvent(name)!, params);
  if (index === 0) return [event("Opened", [from, usd, issued])];
  if (index <= 8) return [event("Ordered", [buyers[index - 1], index])];
  const start = (index - 9) * 2;
  return [
    ...buyers.slice(start, start + 2).map((b) => event("Delivered", [b])),
    ...(index === 12 ? [event("Settled", [8])] : []),
  ];
}
function routes(index: number) {
  if (index === 0) return [];
  if (index <= 8)
    return [
      [usd, ZeroAddress, buyers[index - 1]],
      [usd, buyers[index - 1], contract],
    ];
  const start = (index - 9) * 2;
  return [
    ...buyers.slice(start, start + 2).flatMap((b) => [
      [issued, ZeroAddress, b],
      [usd, contract, b],
    ]),
    ...(index === 12 ? [[usd, contract, from]] : []),
  ];
}
function verify(row: Row, i: number) {
  if (
    row?.status !== "0x1" ||
    row.error ||
    !Array.isArray(row.logs) ||
    row.returnData !== (i === 0 ? sale.deployedBytecode : "0x")
  )
    throw Error("STEP " + i);
  const expected = saleEvents(i);
  const events = row.logs.filter((l) => getAddress(l.address) === contract);
  if (
    events.length !== expected.length ||
    expected.some(
      (e, k) =>
        e.data !== events[k].data ||
        JSON.stringify(e.topics) !== JSON.stringify(events[k].topics),
    )
  )
    throw Error("EVENT " + i);
  const transfers = row.logs.filter(
    (l) =>
      [usd, issued].includes(getAddress(l.address)) &&
      l.topics[0] === coin.getEvent("ConfidentialTransfer")!.topicHash,
  );
  const targets = routes(i);
  if (transfers.length !== targets.length)
    throw Error("TRANSFERS " + i + " " + transfers.length);
  for (const [j, [asset, src, dst]] of targets.entries()) {
    const entry = transfers[j];
    const decoded = coin.decodeEventLog(
      "ConfidentialTransfer",
      entry.data,
      entry.topics,
    );
    if (
      getAddress(entry.address) !== asset ||
      decoded[0] !== src ||
      decoded[1] !== dst ||
      !isHexString(decoded[2], 32) ||
      BigInt(decoded[2]) === 0n
    )
      throw Error("TOKEN " + i);
  }
  const gas = Number(row.gasUsed);
  if (!Number.isSafeInteger(gas) || gas < 21000 || gas > 15000000)
    throw Error("GAS");
  return gas;
}
export function checkEight(
  raw: unknown,
  reader: Pick<Reader, "block" | "blockHash">,
) {
  if (
    !Array.isArray(raw) ||
    raw.length !== 1 ||
    raw[0]?.parentHash !== reader.blockHash ||
    Number(raw[0].number) !== reader.block + 1 ||
    !Array.isArray(raw[0].calls) ||
    raw[0].calls.length !== 13
  )
    throw Error("BLOCK");
  const gas = (raw[0].calls as Row[]).map(verify);
  return { block: reader.block, gas, used: gas.reduce((n, g) => n + g, 0) };
}
export async function runEight(signal: AbortSignal) {
  const calls = await eightCalls();
  return atBlock(
    signal,
    async (reader) =>
      checkEight(await reader.simulateBlock(calls, from), reader),
    undefined,
    true,
  );
}
