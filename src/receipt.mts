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
