import { isHexString, type JsonRpcSigner, type VoidSigner } from "ethers";
import { reconcileReceipt } from "./receipt.mts";
import { session } from "./sdk";
import type { ReceiptRead } from "./receiptRead";
import type { Receipt } from "./model";
type Hex = `0x${string}`;
export async function seal(
  signer: JsonRpcSigner | VoidSigner,
  address: string,
  qty: number,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const sdk = session(signer);
  try {
    const { encryptedValues, inputProof } = await sdk.encrypt(
      {
        contractAddress: address as Hex,
        userAddress: signer.address as Hex,
        values: [{ value: BigInt(qty), type: "euint32" }],
      },
      { signal },
    );
    signal.throwIfAborted();
    if (
      !isHexString(encryptedValues[0], 32) ||
      !isHexString(inputProof, true) ||
      inputProof === "0x"
    )
      throw Error("PROOF");
    return { handle: encryptedValues[0], proof: inputProof };
  } finally {
    sdk.dispose();
  }
}
export async function reveal(
  signer: JsonRpcSigner,
  address: string,
  handles: string[],
  signal: AbortSignal,
  checkActive: () => Promise<void>,
  read: ReceiptRead,
): Promise<Receipt> {
  const sdk = session(signer);
  try {
    const contractAddress = address as Hex;
    signal.throwIfAborted();
    read.beforeSignature();
    await sdk.permits.grantPermit([contractAddress]);
    await read.afterSignature();
    await checkActive();
    signal.throwIfAborted();
    const values = await sdk.decryption.decryptValues(
      handles.map((h) => ({ encryptedValue: h as Hex, contractAddress })),
      { signal },
    );
    signal.throwIfAborted();
    return reconcileReceipt(handles.map((h) => values[h as Hex]));
  } finally {
    sdk.dispose();
  }
}
