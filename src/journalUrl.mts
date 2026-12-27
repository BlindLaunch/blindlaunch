import type { Action, RecordLink } from "./journal.mts";

const prefix = "#v1/97/";
export const reviewQuery = "?view=transactions";
export const proofQuery = "?view=proof";
export const threeQuery = "?view=three";
const maxLength = 800;

// A fragment carries public references only. Never serialize a receipt, a
// precomputed verdict, a sender, a user amount, or a caller-provided endpoint.
export function transactionFragment(address: string, items: RecordLink[]) {
  if (
    !/^0x[0-9a-f]{40}$/i.test(address) ||
    items.some((item) => !/^0x[0-9a-f]{64}$/i.test(item.hash))
  )
    throw Error("LINK");
  const fragment =
    prefix +
    address.slice(2).toLowerCase() +
    "/" +
    items
      .map(({ action, block, hash }) =>
        [action, block, hash.slice(2).toLowerCase()].join("."),
      )
      .join("/");
  readTransactionFragment(fragment);
  return fragment;
}

export function readTransactionFragment(fragment: string) {
  if (fragment.length > maxLength || !fragment.startsWith(prefix))
    throw Error("LINK");
  const [sale, ...refs] = fragment.slice(prefix.length).split("/");
  if (
    !/^[0-9a-f]{40}$/.test(sale) ||
    /^0+$/.test(sale) ||
    !refs.length ||
    refs.length > 8
  )
    throw Error("LINK");
  const seen = new Set<string>();
  const transactions = refs.map((ref): RecordLink => {
    const match =
      /^(deploy|join|settle|claim)\.([1-9][0-9]{0,15})\.([0-9a-f]{64})$/.exec(
        ref,
      );
    if (
      !match ||
      !Number.isSafeInteger(Number(match[2])) ||
      seen.has(match[3]) ||
      /^0+$/.test(match[3])
    )
      throw Error("LINK");
    seen.add(match[3]);
    return {
      action: match[1] as Action,
      block: Number(match[2]),
      hash: "0x" + match[3],
    };
  });
  return { address: "0x" + sale, transactions };
}
