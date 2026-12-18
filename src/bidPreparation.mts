import type { OnChain } from "./model";

export type BidPhase = "preflight" | "encrypt" | "recheck" | "wallet";
export type BidUpdate = (phase: "encrypt" | "recheck", state: OnChain) => void;

export function requireOpenRound(state: OnChain, minimumBlock: number) {
  if (state.block < minimumBlock) throw Error("BEHIND");
  if (
    state.joined ||
    state.settled ||
    state.participants.length >= 3 ||
    (state.deadline > 0 && state.timestamp >= state.deadline)
  )
    throw Error("ROUND_CHANGED");
}

// The timer only schedules reads. The chain decides whether bidding is open.
// A proof that arrives after a stop, timeout or closed round must never be used.
export async function prepareBid<T>(
  read: () => Promise<OnChain>,
  encrypt: (signal: AbortSignal) => Promise<T>,
  minimumBlock: number,
  update: BidUpdate,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  let latest = await read();
  signal.throwIfAborted();
  requireOpenRound(latest, minimumBlock);
  update("encrypt", latest);

  const watch = new AbortController();
  const work = AbortSignal.any([signal, watch.signal]);
  let timer: ReturnType<typeof setTimeout>;
  const monitor = new Promise<never>((_, reject) => {
    work.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(work.reason);
      },
      { once: true },
    );
    function schedule() {
      const seconds = latest.deadline ? latest.deadline - latest.timestamp : 12;
      timer = setTimeout(check, Math.min(12, Math.max(1, seconds)) * 1000);
    }
    async function check() {
      try {
        work.throwIfAborted();
        const next = await read();
        work.throwIfAborted();
        requireOpenRound(next, latest.block);
        latest = next;
        update("encrypt", latest);
        schedule();
      } catch (error) {
        if (!work.aborted) reject(error);
      }
    }
    schedule();
  });
  try {
    const proof = await Promise.race([encrypt(work), monitor]);
    work.throwIfAborted();
    update("recheck", latest);
    return { proof, minimumBlock: latest.block };
  } finally {
    watch.abort();
  }
}
