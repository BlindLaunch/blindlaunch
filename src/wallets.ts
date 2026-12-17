import type { Eip1193Provider } from "ethers";

export type BrowserWallet = Eip1193Provider & {
  on?: (event: string, f: () => void) => void;
  removeListener?: (event: string, f: () => void) => void;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  isMetaMask?: boolean;
};
export type WalletChoice = { provider: BrowserWallet; name: string };
declare global {
  interface Window {
    ethereum?: BrowserWallet & { providers?: BrowserWallet[] };
    okxwallet?: Partial<BrowserWallet> & { ethereum?: BrowserWallet };
  }
}

function usable(value: unknown): value is BrowserWallet {
  try {
    return typeof (value as BrowserWallet)?.request === "function";
  } catch {
    return false;
  }
}

// EIP-6963 announcements can arrive before or after a click. Never use the
// supplied icon or treat the wallet's self-reported name as an identity.
const announced = new Map<
  BrowserWallet,
  { name: string; rdns: string; uuid: string }
>();
const listeners = new Set<() => void>();
window.addEventListener("eip6963:announceProvider", (event) => {
  const detail = (event as CustomEvent).detail;
  const provider = detail?.provider;
  const name = detail?.info?.name;
  if (
    !usable(provider) ||
    typeof name !== "string" ||
    !name.trim() ||
    announced.has(provider) ||
    announced.size >= 32
  )
    return;
  const rdns =
    typeof detail.info.rdns === "string" ? detail.info.rdns.toLowerCase() : "";
  const uuid = typeof detail.info.uuid === "string" ? detail.info.uuid : "";
  if (uuid && [...announced.values()].some((item) => item.uuid === uuid))
    return;
  announced.set(provider, { name: name.trim().slice(0, 48), rdns, uuid });
  listeners.forEach((update) => update());
});

export function discoverWallets(): WalletChoice[] {
  const found = new Map<BrowserWallet, string>();
  // One extension can expose several different proxy objects. Prefer its
  // dedicated bridge over legacy aliases, never merge by display name alone.
  const isOkx = (w: BrowserWallet) => !!(w.isOkxWallet || w.isOKExWallet);
  let dedicated: BrowserWallet | undefined;
  let hasOkx = false;
  let hasMetaMask = false;
  try {
    const okx = window.okxwallet;
    const evm = usable(okx) ? okx : okx?.ethereum;
    if (usable(evm)) {
      dedicated = evm;
      hasOkx = true;
      found.set(evm, "OKX Wallet");
    }
  } catch {
    /* A blocked extension must not hide other providers. */
  }
  for (const [wallet, info] of announced) {
    if (wallet === dedicated) continue;
    const okx =
      ["com.okex.wallet", "com.okx.wallet", "com.okx.web3"].includes(
        info.rdns,
      ) || isOkx(wallet);
    if (okx && hasOkx) continue;
    hasOkx ||= okx;
    hasMetaMask ||= info.rdns === "io.metamask";
    found.set(wallet, okx ? "OKX Wallet" : info.name);
  }
  try {
    const injected = window.ethereum;
    const legacy = injected?.providers;
    const candidates =
      Array.isArray(legacy) && legacy.some(usable) ? legacy : [injected];
    for (const wallet of candidates) {
      if (!usable(wallet) || found.has(wallet) || announced.has(wallet))
        continue;
      if (isOkx(wallet)) {
        if (!hasOkx) found.set(wallet, "OKX Wallet");
        hasOkx = true;
      } else if (wallet.isMetaMask) {
        if (!hasMetaMask) found.set(wallet, "MetaMask");
      } else found.set(wallet, "");
    }
  } catch {
    /* Site access can be disabled for the global provider. */
  }
  return Array.from(found, ([provider, name]) => ({ provider, name }));
}

export function requestWallets() {
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  return discoverWallets();
}

export function watchWallets(update: () => void) {
  listeners.add(update);
  const refresh = () => {
    requestWallets();
    update();
  };
  window.addEventListener("focus", refresh);
  window.addEventListener("ethereum#initialized", refresh);
  window.addEventListener("okxwallet#initialized", refresh);
  refresh();
  return () => {
    listeners.delete(update);
    window.removeEventListener("focus", refresh);
    window.removeEventListener("ethereum#initialized", refresh);
    window.removeEventListener("okxwallet#initialized", refresh);
  };
}
