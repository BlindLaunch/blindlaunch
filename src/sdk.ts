import { MemoryStorage, ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import type { JsonRpcSigner, VoidSigner } from "ethers";

export function session(signer: JsonRpcSigner | VoidSigner) {
  return new ZamaSDK(
    createConfig({
      signer,
      chains: [bscTestnet],
      storage: new MemoryStorage(),
      permitTTL: 1,
      relayers: { [bscTestnet.id]: web({ timeout: 180000 }) },
    }),
  );
}
