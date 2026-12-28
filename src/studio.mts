export type Terms = {
  ticker: string;
  supply: number;
  price: number;
  seats: number;
  minutes: number;
};
export type Receipt = {
  quantity: number;
  allocation: number;
  cost: number;
  refund: number;
};
export const defaults: Terms = {
  ticker: "ORBIT",
  supply: 8000,
  price: 2,
  seats: 8,
  minutes: 60,
};
export const example = [300, 600, 1050, 2300, 1800, 7200, 3050, 250];
export function valid(t: Terms) {
  return (
    /^[A-Z][A-Z0-9]{1,7}$/.test(t.ticker) &&
    t.ticker !== "TUSD" &&
    [t.supply, t.price, t.seats, t.minutes].every(Number.isSafeInteger) &&
    t.supply >= t.seats &&
    t.supply <= 100000 &&
    t.seats >= 2 &&
    t.seats <= 8 &&
    t.price >= 1 &&
    t.price <= 100 &&
    t.minutes >= 5 &&
    t.minutes <= 1440
  );
}
// Independent plaintext water filling for the editable preview. When the
// cap binds, reserve any integer remainder instead of rewarding later seats.
export function preview(terms: Terms, quantities: number[]) {
  if (
    !valid(terms) ||
    quantities.length > terms.seats ||
    quantities.some(
      (q) => !Number.isSafeInteger(q) || q < 0 || q > terms.supply,
    )
  )
    throw Error("INPUT");
  const { supply, price } = terms;
  const sorted = [...quantities].sort((a, b) => a - b);
  let left = supply,
    cap = supply;
  for (const [i, q] of sorted.entries()) {
    const limit = Math.floor(left / (sorted.length - i));
    if (q > limit) {
      cap = limit;
      break;
    }
    left -= q;
  }
  const rows = quantities.map((quantity) => {
    const allocation = Math.min(quantity, cap);
    return {
      quantity,
      allocation,
      cost: allocation * price,
      refund: (quantity - allocation) * price,
    };
  });
  const sum = (key: keyof Receipt) => rows.reduce((s, r) => s + r[key], 0);
  return {
    rows,
    issued: sum("allocation"),
    orders: sum("quantity"),
    revenue: sum("cost"),
    refunds: sum("refund"),
    cap,
  };
}
export function checkReceipt(
  t: Pick<Terms, "supply" | "price">,
  values: number[],
): Receipt {
  const [quantity, allocation, cost, refund] = values;
  if (
    values.length !== 4 ||
    values.some((v) => !Number.isSafeInteger(v) || v < 0) ||
    quantity > t.supply ||
    allocation > quantity ||
    cost !== allocation * t.price ||
    cost + refund !== quantity * t.price
  )
    throw Error("RECEIPT");
  return { quantity, allocation, cost, refund };
}
