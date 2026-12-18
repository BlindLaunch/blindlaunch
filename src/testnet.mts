import type { Eip1193Provider } from "ethers";

export const testnet = {
  id: 97,
  name: "BSC Testnet",
  currency: "tBNB",
  rpc: "https://bsc-testnet.bnbchain.org",
  explorer: "https://testnet.bscscan.com/",
} as const;
const chainId = "0x" + testnet.id.toString(16);

export async function ensureTestnet(wallet: Eip1193Provider) {
  const selected = async () =>
    Number(await wallet.request({ method: "eth_chainId" })) === testnet.id;
  const networkRequest = async (
    request: Parameters<Eip1193Provider["request"]>[0],
  ) => {
    try {
      return await wallet.request(request);
    } catch (err) {
      const code = (err as { code?: number })?.code;
      if (code === 4200 || code === -32601) throw Error("CHAIN");
      throw err;
    }
  };
  const select = () =>
    networkRequest({
      method: "wallet_switchEthereumChain",
      params: [{ chainId }],
    });
  if (await selected()) return;
  try {
    await select();
  } catch (err) {
    const e = err as {
      code?: number;
      data?: { originalError?: { code?: number } };
    };
    if (
      e?.code !== 4902 &&
      !(e?.code === -32603 && e.data?.originalError?.code === 4902)
    )
      throw err;
    await networkRequest({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId,
          chainName: testnet.name,
          nativeCurrency: {
            name: "Testnet BNB",
            symbol: testnet.currency,
            decimals: 18,
          },
          rpcUrls: [testnet.rpc],
          blockExplorerUrls: [testnet.explorer],
        },
      ],
    });
    // Wallets can add the chain without selecting it.
    if (!(await selected())) await select();
  }
  if (!(await selected())) throw Error("CHAIN");
}
