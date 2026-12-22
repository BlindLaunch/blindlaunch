// Only the in-memory test build resolves ./sdk to this module.
// The fake permit does not request a wallet signature.
import { VoidSigner } from "ethers";

export function session(signer) {
  let scope;
  return {
    encrypt: async ({ contractAddress, userAddress, values }) => {
      if (signer instanceof VoidSigner && window.probeSeal) {
        return window.probeSeal(Number(values[0].value), {
          contractAddress,
          userAddress,
          signer: signer.address,
        });
      }
      if (userAddress !== signer.address) throw Error("test account changed");
      await window.testPause?.("encrypt");
      const data = await window.localSeal(
        contractAddress,
        Number(values[0].value),
      );
      window.returnedProofs = (window.returnedProofs ?? 0) + 1;
      return data;
    },
    permits: {
      grantPermit: async ([address]) => {
        window.permitCount = (window.permitCount ?? 0) + 1;
        scope = address;
        await window.testPause?.("permit");
        if (window.rejectPermit)
          throw Object.assign(Error("Rejected"), { code: 4001 });
      },
    },
    decryption: {
      decryptValues: async (fields) => {
        if (
          fields.length !== 4 ||
          fields.some((f) => f.contractAddress !== scope)
        )
          throw Error("test permit scope");
        const data = await window.localRead(
          scope,
          fields.map((f) => f.encryptedValue),
        );
        await window.testPause?.("decrypt");
        window.readsReturned = (window.readsReturned ?? 0) + 1;
        if (window.wrongFill) {
          data[fields[1].encryptedValue]--;
          data[fields[2].encryptedValue]++;
          data[fields[3].encryptedValue]++;
        }
        if (window.badReceipt) data[fields[1].encryptedValue] = -1;
        return data;
      },
    },
    dispose: () => {
      scope = undefined;
    },
  };
}
