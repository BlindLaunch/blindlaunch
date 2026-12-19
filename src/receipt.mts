import type { Receipt } from "./allocation.mts";

function readAmount(value: unknown) {
  if (
    typeof value !== "bigint" &&
    typeof value !== "number" &&
    !(
      typeof value === "string" &&
      /^(?:[0-9]{1,10}|0x[0-9a-f]{1,64})$/i.test(value)
    )
  )
    throw Error("Receipt verification failed");
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount < 0 || amount > 3000)
    throw Error("Receipt verification failed");
  return amount;
}

export function reconcileReceipt(values: readonly unknown[]): Receipt {
  if (values.length !== 4) throw Error("Receipt verification failed");
  const [bid, allocation, refund, credits] = Array.from(values, readAmount);
  if (allocation + refund !== bid || credits + allocation !== 3000)
    throw Error("Receipt verification failed");
  return { bid, allocation, refund, credits };
}

// Apply only the public constraints. Never reconstruct other private bids.
// GuidedLaunch has fixed public bids of 600 and 2400. The open seat can
// receive at most half of the 2400 remaining after the small order fills.
export function fillBound(bid: number, guided: boolean, seatCount: number) {
  if (![1, 2, 3].includes(seatCount) || (guided && seatCount !== 3))
    throw Error("Receipt verification failed");
  return Math.min(bid, guided ? 1200 : Math.floor(3000 / seatCount));
}

export function checkAllocation(
  receipt: Receipt,
  guided: boolean,
  seatCount: number,
) {
  const { bid, allocation } = receipt;
  const bound = fillBound(bid, guided, seatCount);
  if (guided ? allocation !== bound : allocation < bound)
    throw Error("Receipt verification failed");
  return receipt;
}
