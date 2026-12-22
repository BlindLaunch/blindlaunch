import {
  BrowserProvider,
  Contract,
  ContractFactory,
  getAddress,
  keccak256,
  isError,
  type TransactionResponse,
} from "ethers";
import { needsFeeReview, walletQuote } from "./deployment.mts";
import { ensureTestnet } from "./testnet.mts";
import data from "./saleBuild.mts";
import guidedData from "./guidedBuild.mts";
import type { OnChain } from "./model";
import {
  prepareBid,
  requireOpenRound,
  type BidUpdate,
} from "./bidPreparation.mts";
import type { ReceiptRead } from "./receiptRead";
import { checkAllocation } from "./receipt.mts";
import { confirmLink } from "./journal.mts";
import type { Action, RecordLink } from "./journal.mts";
import type { TabRound } from "./tabRound";
import type { BrowserWallet } from "./wallets";
type Confirmed = (entry: RecordLink) => void;
export type PendingTx = { hash: string; address: string; action: Action };

async function waitForConfirmation(
  session: Session,
  tx: TransactionResponse,
  address: string,
  action: Action,
  report: (pending: PendingTx) => void,
  confirmed: Confirmed,
  signal: AbortSignal,
) {
  let hash = tx.hash;
  report({ hash, address, action });
  const receipt = await tx.wait(1, 60000).catch((e: unknown) => {
    // A wallet speed-up replaces the hash, even if the call is unchanged.
    if (
      !isError(e, "TRANSACTION_REPLACED") ||
      e.cancelled ||
      e.reason !== "repriced"
    )
      throw e;
    hash = e.replacement.hash;
    report({ hash, address, action });
    return e.receipt;
  });
  signal.throwIfAborted();
  if (!receipt) throw Error("PENDING");
  if (receipt.status === 0) throw Error("REVERTED");
  const { link } = confirmLink(action, hash, address, receipt, session.account);
  if (action === "deploy") await verified(session, address);
  signal.throwIfAborted();
  confirmed(link);
}

export async function confirmPending(
  session: Session,
  pending: PendingTx,
  signal: AbortSignal,
) {
  await check(session);
  signal.throwIfAborted();
  const receipt = await session.provider.getTransactionReceipt(pending.hash);
  if (!receipt) throw Error("PENDING");
  if (receipt.status === 0) throw Error("REVERTED");
  const { link } = confirmLink(
    pending.action,
    pending.hash,
    pending.address,
    receipt,
    session.account,
  );
  if (pending.action === "deploy") await verified(session, pending.address);
  await check(session);
  signal.throwIfAborted();
  return link;
}

export async function restoreRound(
  session: Session,
  saved: TabRound,
  signal: AbortSignal,
) {
  await check(session);
  signal.throwIfAborted();
  const address = getAddress(saved.address);
  const receipts = await Promise.all(
    saved.links.map(({ hash }) => session.provider.getTransactionReceipt(hash)),
  );
  signal.throwIfAborted();
  const links: RecordLink[] = [];
  let reverted = false;
  for (const [index, row] of saved.links.entries()) {
    const receipt = receipts[index];
    if (!receipt) throw Error("PENDING");
    if (getAddress(receipt.from) !== session.account)
      throw Error("OTHER_WALLET");
    if (receipt.status === 0 && index === saved.links.length - 1) {
      reverted = true;
      break;
    }
    links.push(
      confirmLink(row.action, row.hash, address, receipt, session.account).link,
    );
  }
  const failedDeploy = reverted && saved.links[0].action === "deploy";
  const state = failedDeploy ? undefined : await snapshot(session, address);
  if (state && links.some((link) => link.block > state.block))
    throw Error("PENDING");
  await check(session);
  signal.throwIfAborted();
  return { address: failedDeploy ? "" : address, state, links, reverted };
}

export async function connect(w: BrowserWallet) {
  // Ask the selected extension for access before requesting a switch. Some
  // wallets disallow switching networks until this site is authorized.
  const accounts = await w.request({ method: "eth_requestAccounts" });
  if (!Array.isArray(accounts) || !accounts[0]) throw Error("ACCOUNT");
  await ensureTestnet(w);
  const provider = new BrowserProvider(w, undefined, { cacheTimeout: -1 });
  const signer = await provider.getSigner();
  if (signer.address !== getAddress(accounts[0])) throw Error("ACCOUNT");
  if ((await provider.getNetwork()).chainId !== 97n) throw Error("CHAIN");
  return { provider, signer, account: signer.address, wallet: w };
}
export type Session = Awaited<ReturnType<typeof connect>>;
async function check({ provider, account }: Session) {
  if (Number(await provider.send("eth_chainId", [])) !== 97)
    throw Error("CHAIN");
  const [active] = await provider.send("eth_accounts", []);
  if (!active || getAddress(active) !== account) throw Error("ACCOUNT");
}
export type DeploymentQuote = ReturnType<typeof walletQuote> & {
  previousFee?: string;
};

export async function previewDeployment(
  session: Session,
  guided: boolean,
  signal: AbortSignal,
): Promise<DeploymentQuote> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      estimateDeployment(session, guided, signal),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(Error("PREFLIGHT_TIMEOUT")), 25000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}
async function estimateDeployment(
  session: Session,
  guided: boolean,
  signal: AbortSignal,
): Promise<DeploymentQuote> {
  await check(session);
  signal.throwIfAborted();
  const build = guided ? guidedData : data;
  const { account, provider } = session;
  const tx = { from: account, data: build.bytecode, value: "0x0" };
  const [balance, gas, price, runtime] = await Promise.all([
    provider.send("eth_getBalance", [account, "latest"]),
    provider.send("eth_estimateGas", [tx]),
    provider.send("eth_gasPrice", []),
    provider.send("eth_call", [tx, "latest"]),
  ]);
  signal.throwIfAborted();
  const quote = walletQuote(guided, runtime, gas, price, balance);
  await check(session);
  signal.throwIfAborted();
  return quote;
}

export async function deploy(
  session: Session,
  report: (pending: PendingTx) => void,
  guided: boolean,
  confirmed: Confirmed,
  signal: AbortSignal,
  ready: () => void,
  reviewed: DeploymentQuote,
): Promise<string | DeploymentQuote> {
  const quote = await previewDeployment(session, guided, signal);
  signal.throwIfAborted();
  // Return to the review step before invoking the signer if the estimate rose.
  if (!quote.funded || needsFeeReview(reviewed.fee, quote.fee)) {
    return { ...quote, previousFee: reviewed.fee };
  }
  const build = guided ? guidedData : data;
  const factory = new ContractFactory(
    build.abi,
    build.bytecode,
    session.signer,
  );
  signal.throwIfAborted();
  ready();
  const result = await factory.deploy();
  const tx = result.deploymentTransaction()!;
  const address = await result.getAddress();
  await waitForConfirmation(
    session,
    tx,
    address,
    "deploy",
    report,
    confirmed,
    signal,
  );
  return address;
}
async function verified(session: Session, address: string) {
  await check(session);
  const code = await session.provider.getCode(getAddress(address));
  const codeHash = keccak256(code);
  const guided = codeHash === keccak256(guidedData.deployedBytecode);
  if (!guided && codeHash !== keccak256(data.deployedBytecode))
    throw Error("UNKNOWN");
  return { sale: new Contract(address, data.abi, session.signer), guided };
}
export async function snapshot(
  session: Session,
  address: string,
): Promise<OnChain> {
  return readState(session, await verified(session, address));
}
async function readState(
  session: Session,
  { sale, guided }: Awaited<ReturnType<typeof verified>>,
): Promise<OnChain> {
  const block = await session.provider.getBlock("latest");
  if (!block) throw Error("RPC");
  const at = { blockTag: block.number };
  const [count, deadline, settled, t] = await Promise.all([
    sale.count(at),
    sale.deadline(at),
    sale.settled(at),
    sale.tickets(session.account, at),
  ]);
  const participants = await Promise.all(
    Array.from({ length: Number(count) }, (_, i) => sale.seats(i, at)),
  );
  return {
    guided,
    participants,
    deadline: Number(deadline),
    settled,
    joined: t.joined,
    claimed: t.claimed,
    timestamp: block.timestamp,
    block: block.number,
    handles: [t.bid, t.allocation, t.refund, t.credits],
  };
}
export async function write(
  session: Session,
  address: string,
  action: "join" | "settle" | "claim",
  amount: number,
  report: (pending: PendingTx) => void,
  ready: () => void,
  confirmed: Confirmed,
  signal: AbortSignal,
  minimumBlock: number,
  update: BidUpdate,
) {
  let args: string[] = [];
  if (action === "join") {
    if (!Number.isInteger(amount) || amount < 1 || amount > 3000)
      throw Error("AMOUNT");
    const result = await prepareBid(
      () => snapshot(session, address),
      async (work) => {
        const { seal } = await import("./zama");
        work.throwIfAborted();
        return seal(session.signer, address, amount, work);
      },
      minimumBlock,
      update,
      signal,
    );
    minimumBlock = result.minimumBlock;
    args = [result.proof.handle, result.proof.proof];
  }
  // A completed proof does not reserve a seat. Recheck code, state and account
  // after encryption and before handing the request to the wallet.
  signal.throwIfAborted();
  const round = await verified(session, address);
  signal.throwIfAborted();
  const latest = await readState(session, round);
  signal.throwIfAborted();
  if (latest.block < minimumBlock) throw Error("BEHIND");
  if (action === "join") requireOpenRound(latest, minimumBlock);
  const closed =
    latest.participants.length === 3 ||
    (latest.deadline > 0 && latest.timestamp >= latest.deadline);
  if (
    (action === "settle" && (!closed || latest.settled)) ||
    (action === "claim" &&
      (!latest.settled || !latest.joined || latest.claimed))
  )
    throw Error("ROUND_CHANGED");
  await check(session);
  signal.throwIfAborted();
  ready();
  const tx = await round.sale[action](...args);
  await waitForConfirmation(
    session,
    tx,
    address,
    action,
    report,
    confirmed,
    signal,
  );
}
export async function openReceipt(
  session: Session,
  address: string,
  signal: AbortSignal,
  expected: OnChain,
  read: ReceiptRead,
) {
  const state = await snapshot(session, address);
  signal.throwIfAborted();
  if (state.block < expected.block) throw Error("BEHIND");
  if (
    state.guided !== expected.guided ||
    state.participants.length !== expected.participants.length ||
    !state.participants.includes(session.account) ||
    state.participants.some(
      (account, i) => account !== expected.participants[i],
    ) ||
    state.handles.some((h, i) => h !== expected.handles[i]) ||
    !state.claimed ||
    !state.settled ||
    !state.joined ||
    state.handles.some((h) => !/^0x[0-9a-f]{64}$/i.test(h) || BigInt(h) === 0n)
  )
    throw Error("NOT_CLAIMED");
  const { reveal } = await import("./zama");
  signal.throwIfAborted();
  await check(session);
  signal.throwIfAborted();
  const result = await reveal(
    session.signer,
    address,
    state.handles,
    signal,
    () => check(session),
    read,
  );
  signal.throwIfAborted();
  await check(session);
  signal.throwIfAborted();
  return checkAllocation(result, state.guided, state.participants.length);
}
