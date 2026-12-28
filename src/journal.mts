import { getAddress, Interface, isHexString } from "ethers";
import abi from "./saleBuild.mts";
import { normalizeSale, readPublicRound } from "./publicRound.mts";
import { atBlock, type Reader } from "./replay.mts";

const contract = new Interface(abi.abi);
const actions = ["deploy", "join", "settle", "claim"] as const;
export type Action = (typeof actions)[number];
export type RecordLink = { action: Action; hash: string; block: number };
type RawReceipt = {
  status: string | number | null;
  blockNumber: number | string;
  hash?: string;
  transactionHash?: string;
  from: string;
  to: string | null;
  contractAddress?: string | null;
  logs: ReadonlyArray<{
    address: string;
    topics: readonly string[];
    data: string;
  }>;
};
export type Bundle = { address: string; transactions: RecordLink[] };

// The browser intentionally exports only public references. On review,
// fetch each receipt independently from a fixed chain 97 provider.
export function confirmLink(
  action: Action,
  hash: string,
  address: string,
  receipt: RawReceipt,
  account?: string,
) {
  const block = Number(receipt.blockNumber);
  const sender = getAddress(receipt.from);
  if (
    !isHexString(hash, 32) ||
    Number(receipt.status) !== 1 ||
    !Number.isSafeInteger(block) ||
    block < 1 ||
    (receipt.transactionHash ?? receipt.hash)?.toLowerCase() !==
      hash.toLowerCase() ||
    (account && getAddress(account) !== sender)
  )
    throw Error("RECEIPT");
  const sale = normalizeSale(address);
  const link = { action, hash, block };
  if (action === "deploy") {
    if (
      receipt.to !== null ||
      !receipt.contractAddress ||
      getAddress(receipt.contractAddress) !== sale
    )
      throw Error("WRONG_SALE");
    return { link, sender };
  }
  if (!receipt.to || getAddress(receipt.to) !== sale) throw Error("WRONG_SALE");
  const eventNames = { join: "Joined", settle: "Settled", claim: "Claimed" };
  const events = receipt.logs
    .filter((log) => getAddress(log.address) === sale)
    .map((log) =>
      contract.parseLog({ topics: [...log.topics], data: log.data }),
    )
    .filter((e) => e?.name === eventNames[action]);
  const event = events[0];
  if (
    events.length !== 1 ||
    !event ||
    (action !== "settle" && event.args.who !== sender)
  )
    throw Error("EVENT");
  return {
    link,
    sender,
    seat: action === "join" ? Number(event.args.seat) : undefined,
  };
}

export function parseJournals(texts: string[]): Bundle {
  if (!texts.length || texts.length > 8)
    throw Error("Use 1 to 8 transaction logs");
  let address = "";
  const refs = new Map<string, RecordLink>();
  for (const text of texts) {
    if (text.length > 32768) throw Error("FILE_SIZE");
    const doc = JSON.parse(text);
    if (
      doc?.schema !== "blindlaunch-transactions-v1" ||
      doc.chainId !== 97 ||
      typeof doc.address !== "string" ||
      !Array.isArray(doc.transactions) ||
      !doc.transactions.length ||
      doc.transactions.length > 8
    )
      throw Error("BAD_FILE");
    const sale = normalizeSale(doc.address);
    if (address && address !== sale) throw Error("WRONG_SALE");
    address = sale;
    for (const item of doc.transactions) {
      if (
        !item ||
        !actions.includes(item.action) ||
        !isHexString(item.hash, 32) ||
        !Number.isSafeInteger(item.block) ||
        item.block < 1
      )
        throw Error("BAD_FILE");
      const hash = item.hash.toLowerCase();
      const before = refs.get(hash);
      if (
        before &&
        (before.action !== item.action || before.block !== item.block)
      )
        throw Error("CONFLICT");
      refs.set(hash, { hash, action: item.action, block: item.block });
    }
  }
  if (refs.size > 8) throw Error("BAD_FILE");
  return { address, transactions: [...refs.values()] };
}

type Reference = Pick<RecordLink, "action" | "hash"> & { block?: number };
// Overlap independent reads, then validate each batch in input order. A
// rejected batch cannot advance progress or start the next set of requests.
async function* readEntries(
  transactions: Reference[],
  reader: Reader,
  width: number,
) {
  for (let i = 0; i < transactions.length; i += width) {
    const batch = transactions.slice(i, i + width);
    const receipts = await Promise.all(
      batch.map(({ hash }) => reader.receipt(hash)),
    );
    for (const [j, item] of batch.entries())
      yield { item, raw: receipts[j] as RawReceipt };
  }
}

async function checkEntries(
  address: string,
  transactions: Reference[],
  reader: Reader,
  source: "tab" | "export",
  progress?: (checked: number) => void,
) {
  progress?.(0);
  const round = await readPublicRound(address, reader);
  const checked = [];
  const seats: Record<string, number> = {};
  const seen = new Set<string>();
  let account = "";
  for await (const { item, raw } of readEntries(
    transactions,
    reader,
    source === "export" ? 3 : 1,
  )) {
    const { link, sender, seat } = confirmLink(
      item.action,
      item.hash,
      address,
      raw,
    );
    if (
      link.block > round.block ||
      (source === "export" && link.block !== item.block)
    )
      throw Error("BLOCK");
    if (source === "tab" && account && sender !== account)
      throw Error("OTHER_WALLET");
    account = sender;
    const member = round.seats.find((s) => s.user === sender && !s.example);
    const personal = item.action === "join" || item.action === "claim";
    if (
      (personal && !member) ||
      (item.action === "join" && round.seats[seat!]?.user !== sender) ||
      (item.action === "claim" && !member?.claimed) ||
      (item.action === "settle" && !round.settled)
    )
      throw Error("STATE");
    const key = personal ? item.action + ":" + sender : item.action;
    if (seen.has(key)) throw Error("DUPLICATE");
    seen.add(key);
    if (personal && member) seats[link.hash] = round.seats.indexOf(member) + 1;
    checked.push(link);
    progress?.(checked.length);
  }
  return { round, checked, seen, account, seats };
}

// Tab references carry no block or sender. Derive both from receipts and
// verify the contract and its public state before displaying a continuation.
export async function reviewSaved(
  saved: { address: string; links: Reference[] },
  signal: AbortSignal,
) {
  const address = normalizeSale(saved.address);
  if (!saved.links.length || saved.links.length > 4) throw Error("BAD_FILE");
  return atBlock(
    signal,
    async (reader) => {
      const { round, checked, account } = await checkEntries(
        address,
        saved.links,
        reader,
        "tab",
      );
      const mine = round.seats.find((s) => s.user === account && !s.example);
      return {
        block: round.block,
        transactions: checked,
        account,
        settled: round.settled,
        joined: !!mine,
        claimed: !!mine?.claimed,
        full: round.seats.length === 3,
        expired:
          reader.timestamp !== undefined &&
          round.deadline > 0 &&
          reader.timestamp >= round.deadline,
      };
    },
    undefined,
    true,
  );
}
export type SavedReview = Awaited<ReturnType<typeof reviewSaved>>;

export async function verifyJournal(
  { address, transactions }: Bundle,
  reader: Reader,
  progress?: (checked: number) => void,
) {
  const { round, checked, seen, seats } = await checkEntries(
    address,
    transactions,
    reader,
    "export",
    progress,
  );
  const expected = [
    "deploy",
    "settle",
    ...round.seats
      .filter((s) => !s.example)
      .flatMap((s) => ["join:" + s.user, "claim:" + s.user]),
  ];
  const missing = expected.filter((key) => !seen.has(key));
  // A missing reference can mean the action happened but the corresponding
  // file is absent. Keep that separate from an unfinished action on chain.
  const gaps = missing.map((key) => {
    const [action, user] = key.split(":");
    const index = round.seats.findIndex((s) => s.user === user);
    const pending =
      action === "settle"
        ? !round.settled
        : action === "claim" && !round.seats[index]?.claimed;
    return {
      action: action as Action,
      seat: index < 0 ? undefined : index + 1,
      pending,
    };
  });
  const complete =
    round.eligible > 0 &&
    round.settled &&
    round.claims === round.eligible &&
    missing.length === 0;
  return {
    address,
    block: round.block,
    blockHash: round.blockHash,
    runtimeHash: round.runtimeHash,
    guided: round.guided,
    participants: round.eligible,
    claims: round.claims,
    complete,
    missing,
    gaps,
    seats,
    transactions: checked.sort((x, y) => x.block - y.block),
    scope:
      "Confirmed transaction events for the participating seats. No evidence of wallet decryption or plaintext amounts.",
  };
}
