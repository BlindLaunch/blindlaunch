import type { Eip1193Provider } from "ethers";

const chainId = "0x61";

export async function ensureTestnet(wallet: Eip1193Provider) {
  const selected = async () =>
    Number(await wallet.request({ method: "eth_chainId" })) === 97;
  const select = () =>
    wallet.request({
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
    await wallet.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId,
          chainName: "BSC Testnet",
          nativeCurrency: { name: "Testnet BNB", symbol: "tBNB", decimals: 18 },
          rpcUrls: ["https://bsc-testnet.bnbchain.org"],
          blockExplorerUrls: ["https://testnet.bscscan.com/"],
        },
      ],
    });
    // Wallets can add the chain without selecting it.
    if (!(await selected())) await select();
  }
  if (!(await selected())) throw Error("CHAIN");
}
