import type { PendingTx } from "./chain";
import type { RecordLink, Action } from "./journal.mts";

const key = "blindlaunch.97.links.v1";
const actions: Action[] = ["deploy", "join", "settle", "claim"];
export type TabRound = {
  address: string;
  links: Pick<RecordLink, "action" | "hash">[];
};

// Store public references for one round in this tab. Never serialize a session,
// a wallet, form data, ciphertexts, a permit, or any receipt values.
export function publicLinks(
  address: string,
  refs: (RecordLink | PendingTx)[],
): TabRound {
  return { address, links: refs.map(({ action, hash }) => ({ action, hash })) };
}
export function rememberRound(
  address: string,
  refs: (RecordLink | PendingTx)[],
) {
  try {
    if (!refs.length) sessionStorage.removeItem(key);
    else
      sessionStorage.setItem(key, JSON.stringify(publicLinks(address, refs)));
    return true;
  } catch {
    return false;
  }
}

// Untrusted hints only. No row is displayed as confirmed before re-reading
// its chain receipt, sender, sale event / creation address and deployed code.
export function readRound(address: string): TabRound | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw || raw.length > 1024) return;
    const saved = JSON.parse(raw);
    if (
      !saved ||
      typeof saved.address !== "string" ||
      !/^0x[\da-f]{40}$/i.test(saved.address) ||
      /^0x0{40}$/i.test(saved.address) ||
      (address && address.toLowerCase() !== saved.address.toLowerCase()) ||
      !Array.isArray(saved.links) ||
      !saved.links.length ||
      saved.links.length > 4
    )
      return;
    const links: TabRound["links"] = [];
    let last = -1;
    for (const { action, hash } of saved.links) {
      const i = actions.indexOf(action);
      if (
        i <= last ||
        typeof hash !== "string" ||
        !/^0x[\da-f]{64}$/i.test(hash) ||
        links.some((row) => row.hash.toLowerCase() === hash.toLowerCase())
      )
        return;
      links.push({ action, hash });
      last = i;
    }
    return { address: saved.address, links };
  } catch {
    return;
  }
}
