import {
  getCreateAddress,
  hexlify,
  JsonRpcProvider,
  randomBytes,
  VoidSigner,
} from "ethers";
import { availableRPC } from "./replay.mts";
import { simulateGuided } from "./guidedCall.mts";
import { testnet } from "./testnet.mts";

export type CheckStep = "network" | "encrypt" | "simulate";
export type BrowserResult = Awaited<ReturnType<typeof checkBrowser>>;

// Fixed public input only. A disposable address label creates the probe in
// eth_call. Its constructor is the bidder and creates the sale at nonce 1.
export async function checkBrowser(
  signal: AbortSignal,
  progress: (step: CheckStep) => void,
) {
  signal.throwIfAborted();
  const host = await availableRPC(signal);
  signal.throwIfAborted();
  progress("encrypt");
  const { seal } = await import("./zama");
  signal.throwIfAborted();
  const from = hexlify(randomBytes(20));
  const bidder = getCreateAddress({ from, nonce: 0 });
  const sale = getCreateAddress({ from: bidder, nonce: 1 });
  const provider = new JsonRpcProvider(host, testnet.id, {
    staticNetwork: true,
    batchMaxCount: 1,
  });
  try {
    const { handle, proof } = await seal(
      new VoidSigner(bidder, provider),
      sale,
      1800,
      signal,
    );
    signal.throwIfAborted();
    progress("simulate");
    const result = await simulateGuided({ from, handle, proof }, signal);
    signal.throwIfAborted();
    return { block: result.block, inputHash: result.inputHash };
  } finally {
    provider.destroy();
  }
}
