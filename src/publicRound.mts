import { getAddress, Interface, keccak256, ZeroAddress } from "ethers";
import build from "./saleBuild.mts";
import guidedBuild from "./guidedBuild.mts";
import { atBlock, type Reader } from "./replay.mts";
const saleHash = keccak256(build.deployedBytecode);
const guidedHash = keccak256(guidedBuild.deployedBytecode);
const abi = new Interface(build.abi);

export function normalizeSale(value: string) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(value.trim())) throw Error("BAD_ADDRESS");
  try {
    const addr = getAddress(value.trim());
    if (addr !== ZeroAddress) return addr;
  } catch {
    /* report the same validation error */
  }
  throw Error("BAD_ADDRESS");
}

export async function readPublicRound(to: string, reader: Reader) {
  const code = await reader.code(to);
  if (code === "0x") throw Error("NO_SALE");
  const runtimeHash = keccak256(code);
  const guided = runtimeHash === guidedHash;
  if (!guided && runtimeHash !== saleHash) throw Error("UNKNOWN_SALE");
  async function view(name: string, args: unknown[] = []) {
    const result = await reader.call({
      to,
      data: abi.encodeFunctionData(name, args),
    });
    return abi.decodeFunctionResult(name, result);
  }
  const [countResult, deadlineResult, settledResult] = await Promise.all([
    view("count"),
    view("deadline"),
    view("settled"),
  ]);
  const count = Number(countResult[0]),
    deadline = Number(deadlineResult[0]),
    settled = Boolean(settledResult[0]);
  if (
    count > 3 ||
    (guided && count < 2) ||
    Boolean(count) !== Boolean(deadline) ||
    (settled && !count) ||
    !Number.isSafeInteger(deadline)
  )
    throw Error("INCONSISTENT");
  const seats = await Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const user = getAddress((await view("seats", [i]))[0]);
      const { joined, claimed } = await view("tickets", [user]);
      const example = guided && i < 2;
      if (!joined || user === ZeroAddress || (claimed && (!settled || example)))
        throw Error("INCONSISTENT");
      // Keep only public status. Do not retain ciphertext handles in exported reports.
      return { user, example, claimed: Boolean(claimed) };
    }),
  );
  if (new Set(seats.map((s) => s.user)).size !== count)
    throw Error("INCONSISTENT");
  const participants = seats.filter((s) => !s.example);
  return {
    address: to,
    block: reader.block,
    blockHash: reader.blockHash,
    runtimeHash,
    guided,
    deadline,
    settled,
    seats,
    claims: participants.filter((s) => s.claimed).length,
    eligible: participants.length,
  };
}
export async function inspectRound(value: string, signal: AbortSignal) {
  const to = normalizeSale(value);
  const state = await atBlock(
    signal,
    async (r) => {
      if (r.timestamp === undefined || r.timestamp <= 0)
        throw Error("INCONSISTENT");
      const round = await readPublicRound(to, r);
      if (
        round.settled &&
        round.seats.length < 3 &&
        r.timestamp < round.deadline
      )
        throw Error("INCONSISTENT");
      return { ...round, timestamp: r.timestamp };
    },
    undefined,
    true,
  );
  return {
    schema: "blindlaunch-public-v1",
    chainId: 97,
    ...state,
    readAt: new Date().toISOString(),
    scope:
      "Public BSC testnet state only. No wallet decryption, amounts, or proof of receipt contents.",
  };
}
export type PublicRound = Awaited<ReturnType<typeof inspectRound>>;
