import {
  Contract,
  ContractFactory,
  JsonRpcProvider,
  formatEther,
  getAddress,
  getCreateAddress,
  isHexString,
  keccak256,
  toQuantity,
  type Provider,
} from "ethers";
import sale from "../artifacts/contracts/StudioSale.sol/StudioSale.json";
import asset from "../artifacts/contracts/StudioSale.sol/RoundAsset.json";
import type { Session } from "./chain";
import { checkReceipt, valid, type Terms } from "./studio.mts";

type Hex = `0x${string}`;
export type Round = Omit<Terms, "minutes"> & {
  address: string;
  usd: string;
  asset: string;
  creator: string;
  buyers: string[];
  settled: boolean;
  processed: number;
  deadline: number;
  closed: boolean;
  block: number;
};
const saleHash = keccak256(sale.deployedBytecode);
const tokenHash = keccak256(asset.deployedBytecode);
async function active({ provider, account }: Session, signal: AbortSignal) {
  const [chain, accounts] = await Promise.all([
    provider.send("eth_chainId", []),
    provider.send("eth_accounts", []),
  ]);
  signal.throwIfAborted();
  if (Number(chain) !== 97 || getAddress(accounts[0]) !== account)
    throw Error("SESSION");
}
async function snapshot(provider: Provider, addr: string): Promise<Round> {
  const address = getAddress(addr);
  const block = await provider.getBlock("latest");
  if (!block || (await provider.getNetwork()).chainId !== 97n)
    throw Error("CHAIN");
  const at = { blockTag: block.number };
  const verify = async (a: string, hash: string) => {
    if (keccak256(await provider.getCode(a, block.number)) !== hash)
      throw Error("UNKNOWN");
  };
  await verify(address, saleHash);
  const s = new Contract(address, sale.abi, provider);
  const [
    creator,
    usd,
    token,
    supply,
    price,
    seats,
    deadline,
    count,
    settled,
    processed,
  ] = await Promise.all(
    [
      "creator",
      "usd",
      "asset",
      "supply",
      "price",
      "capacity",
      "deadline",
      "count",
      "settled",
      "processed",
    ].map((k) => s[k](at)),
  );
  if (
    usd !== getCreateAddress({ from: address, nonce: 1 }) ||
    token !== getCreateAddress({ from: address, nonce: 2 }) ||
    count > seats ||
    seats > 8n ||
    processed > count
  )
    throw Error("UNKNOWN");
  await Promise.all([verify(usd, tokenHash), verify(token, tokenHash)]);
  const u = new Contract(usd, asset.abi, provider),
    a = new Contract(token, asset.abi, provider);
  const [ticker, up, ap, owner1, owner2, buyers] = await Promise.all([
    a.symbol(at),
    u.payment(at),
    a.payment(at),
    u.sale(at),
    a.sale(at),
    Promise.all(
      Array.from({ length: Number(count) }, (_, i) => s.buyers(i, at)),
    ),
  ]);
  const t = {
    ticker,
    supply: Number(supply),
    price: Number(price),
    seats: Number(seats),
  };
  if (
    !valid({ ...t, minutes: 5 }) ||
    !up ||
    ap ||
    owner1 !== address ||
    owner2 !== address ||
    new Set(buyers).size !== buyers.length
  )
    throw Error("UNKNOWN");
  return {
    ...t,
    address,
    creator,
    usd,
    asset: token,
    buyers,
    settled,
    processed: Number(processed),
    deadline: Number(deadline),
    closed: count === seats || block.timestamp >= Number(deadline),
    block: block.number,
  };
}
export async function inspect(addr: string, user?: Session) {
  if (user) return snapshot(user.provider, addr);
  if (!isHexString(addr, 20)) throw Error("UNKNOWN");
  for (const url of [
    "https://bsc-testnet.bnbchain.org",
    "https://bsc-testnet-dataseed.bnbchain.org",
  ]) {
    const p = new JsonRpcProvider(url, undefined, {
      batchMaxCount: 1,
      cacheTimeout: -1,
    });
    try {
      return await snapshot(p, addr);
    } catch (e) {
      if ((e as Error).message === "UNKNOWN" || url.includes("dataseed"))
        throw e;
    } finally {
      p.destroy();
    }
  }
  throw Error("NETWORK");
}
type Request = { to?: string; data: string };
export type Quote = {
  kind: "deploy" | "join" | "settle";
  request: Request;
  fee: bigint;
  account: string;
  amount?: number;
};
async function estimate(user: Session, request: Request, signal: AbortSignal) {
  await active(user, signal);
  const tx = { ...request, from: user.account, value: "0x0" };
  const rpc = (m: string, params: unknown[]) => user.provider.send(m, params);
  const [gas, price, balance, runtime] = await Promise.all([
    rpc("eth_estimateGas", [tx]),
    rpc("eth_gasPrice", []),
    rpc("eth_getBalance", [user.account, "latest"]),
    tx.to ? null : rpc("eth_call", [tx, "latest"]),
  ]);
  if (!tx.to && keccak256(runtime) !== saleHash) throw Error("UNKNOWN");
  const gasLimit = (BigInt(gas) * 12n) / 10n,
    gasPrice = BigInt(price);
  const fee = gasLimit * gasPrice;
  if (gasLimit <= 0n || gasLimit > 15000000n || gasPrice <= 0n)
    throw Error("GAS");
  if (BigInt(balance) < fee) throw Error("FUNDS");
  await active(user, signal);
  return { gasLimit, gasPrice, fee };
}
export function fees(q: Quote) {
  return formatEther(q.fee);
}
export async function prepare(
  user: Session,
  terms: Terms,
  signal: AbortSignal,
  round?: Round,
  amount?: number,
): Promise<Quote> {
  await active(user, signal);
  let request: Request;
  if (!round) {
    if (!valid(terms)) throw Error("INPUT");
    const factory = new ContractFactory(sale.abi, sale.bytecode);
    const { ticker, supply, price, seats, minutes } = terms;
    const tx = await factory.getDeployTransaction(
      ticker,
      supply,
      price,
      seats,
      minutes,
    );
    request = { data: tx.data! };
  } else {
    const r = await inspect(round.address, user);
    if (
      r.settled ||
      r.processed !== round.processed ||
      r.closed !== (amount === undefined)
    )
      throw Error("STALE");
    const c = new Contract(r.address, sale.abi);
    const to = r.address;
    if (amount !== undefined) {
      if (
        r.buyers.includes(user.account) ||
        !Number.isSafeInteger(amount) ||
        amount < 1 ||
        amount > r.supply
      )
        throw Error("INPUT");
      const { seal } = await import("./zama");
      await active(user, signal);
      const { handle, proof } = await seal(user.signer, to, amount, signal);
      request = {
        to,
        data: c.interface.encodeFunctionData("join", [handle, proof]),
      };
    } else request = { to, data: c.interface.encodeFunctionData("settle") };
  }
  const { fee } = await estimate(user, request, signal);
  return {
    kind: !round ? "deploy" : amount === undefined ? "settle" : "join",
    amount,
    request,
    fee,
    account: user.account,
  };
}
export type Pending = { hash: string; address?: string; account: string };
export async function send(
  user: Session,
  quote: Quote,
  signal: AbortSignal,
): Promise<Pending> {
  const { request, account } = quote;
  if (user.account !== account) throw Error("SESSION");
  const { fee, gasLimit, gasPrice } = await estimate(user, request, signal);
  if (fee > quote.fee) throw Error("REPRICE");
  // Going straight through the selected EIP-1193 wallet retains the hash
  // even when the RPC cannot immediately return the pending transaction.
  signal.throwIfAborted();
  const hash = await user.wallet.request({
    method: "eth_sendTransaction",
    params: [
      {
        ...request,
        from: account,
        chainId: "0x61",
        value: "0x0",
        gas: toQuantity(gasLimit),
        gasPrice: toQuantity(gasPrice),
      },
    ],
  });
  if (!isHexString(hash, 32)) throw Error("HASH");
  return { hash, address: request.to, account };
}
export async function confirm(
  user: Session,
  pending: Pending,
  signal: AbortSignal,
) {
  for (let i = 0; i < 35; ++i) {
    await active(user, signal);
    const receipt = await user.provider.send("eth_getTransactionReceipt", [
      pending.hash,
    ]);
    if (receipt) {
      if (
        getAddress(receipt.from) !== pending.account ||
        receipt.transactionHash.toLowerCase() !== pending.hash.toLowerCase() ||
        (receipt.to ? getAddress(receipt.to) : undefined) !== pending.address
      )
        throw Error("HASH");
      if (Number(receipt.status) !== 1) throw Error("REVERT");
      return getAddress(pending.address ?? receipt.contractAddress);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw Error("PENDING");
}
export async function decrypt(
  user: Session,
  round: Round,
  signal: AbortSignal,
) {
  await active(user, signal);
  const r = await inspect(round.address, user);
  const idx = r.buyers.indexOf(user.account);
  if (idx < 0 || idx >= r.processed) throw Error("STALE");
  const contractAddress = r.address as Hex;
  const order = await new Contract(r.address, sale.abi, user.provider).orders(
    user.account,
  );
  const handles = [
    order.quantity,
    order.allocation,
    order.cost,
    order.refund,
  ] as Hex[];
  const { session } = await import("./sdk");
  await active(user, signal);
  const sdk = session(user.signer);
  try {
    await sdk.permits.grantPermit([contractAddress]);
    await active(user, signal);
    const result = await sdk.decryption.decryptValues(
      handles.map((encryptedValue) => ({ encryptedValue, contractAddress })),
      { signal },
    );
    await active(user, signal);
    return checkReceipt(
      r,
      handles.map((h) => Number(result[h])),
    );
  } finally {
    sdk.dispose();
  }
}
