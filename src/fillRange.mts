import {
  allocate,
  comparison,
  examples,
  supply,
  type Bids,
} from "./allocation.mts";

// Three occupied demo seats. Only the public rules and the user's own
// request enter this interval. Each other seat can request 1..supply.
export function sealedBounds(request: number) {
  if (!Number.isInteger(request) || request < 1 || request > supply)
    throw Error("Invalid request");
  return {
    low: Math.min(request, Math.floor(supply / 3)),
    high: Math.min(request, supply - 2),
  };
}

// A public counterfactual with the same totals as A and B.
// This module has no connection to a wallet, an active round or an RPC.
export const pair = [examples[0], comparison] as const;
export const previousTotal = pair[0][0] + pair[0][1];
export const lastBid = pair[0][2];
export const targets = [1000, 1100, 1200, 1300] as const;
export function splitAt(first: number): Bids {
  if (!Number.isInteger(first) || first < 1 || first >= previousTotal)
    throw Error("Invalid split");
  return [first, previousTotal - first, lastBid];
}

export function enumerateFills() {
  const fills = Array.from(
    { length: previousTotal - 1 },
    (_, i) => allocate(splitAt(i + 1)).orders[2].allocation,
  );
  const distinct = new Set(fills);
  return {
    fills,
    distinct: distinct.size,
    min: Math.min(...distinct),
    max: Math.max(...distinct),
    meeting: (target: number) =>
      fills.reduce((count, fill) => count + Number(fill >= target), 0),
  };
}

export function exampleName(bids: Bids) {
  if (bids.every((value, i) => value === pair[0][i])) return "A";
  if (bids.every((value, i) => value === pair[1][i])) return "B";
  return undefined;
}
