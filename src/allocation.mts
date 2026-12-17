// Plaintext reference for public examples only. Never use with wallet data.
export const supply = 3000;
export type Bids = readonly [number, number, number];
export const comparison: Bids = [1400, 1600, 1800];
export const examples: readonly Bids[] = [
  [600, 2400, 1800],
  [500, 200, 400],
  [3000, 3000, 3000],
  [999, 3000, 3000],
];
export type Receipt = {
  bid: number;
  allocation: number;
  refund: number;
  credits: number;
};

export function allocate(bids: Bids) {
  if (
    bids.length !== 3 ||
    !Array.from(bids).every((x) => Number.isInteger(x) && x >= 1 && x <= supply)
  ) {
    throw Error("Invalid sample bids");
  }
  // Fill satisfied orders first. At the first oversubscribed share, freeze
  // a common cap so rounding cannot favor the last participant.
  let remaining = supply;
  let participants: number = bids.length;
  let cap = supply;
  for (const bid of [...bids].sort((a, b) => a - b)) {
    const share = Math.floor(remaining / participants);
    if (bid > share) {
      cap = share;
      break;
    }
    remaining -= bid;
    participants--;
  }
  const orders: Receipt[] = bids.map((bid) => {
    const allocation = Math.min(bid, cap);
    return {
      bid,
      allocation,
      refund: bid - allocation,
      credits: supply - allocation,
    };
  });
  const total = orders.reduce((n, row) => n + row.allocation, 0);
  const demand = orders.reduce((n, row) => n + row.bid, 0);
  return {
    orders,
    total,
    demand,
    unissued: supply - total,
    cap,
    remaining,
    participants,
  };
}
