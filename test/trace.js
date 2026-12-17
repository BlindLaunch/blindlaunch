const { strict: assert } = require("node:assert");
const { ethers, fhevm } = require("hardhat");

describe("Read-only permission and gas trace", function () {
  for (const bids of [
    [600, 2400, 1800],
    [1400, 1600, 1800],
  ]) {
    it(
      "rechecks bid, settlement and claim grants and discards the round " +
        bids.join("/"),
      async function () {
        const { decodeTrace } = await import("../src/trace.mts");
        const [user] = await ethers.getSigners();
        const root = ethers.getCreateAddress({
          from: user.address,
          nonce: await user.getNonce(),
        });
        const child = (nonce) => ethers.getCreateAddress({ from: root, nonce });
        const handles = [],
          proofs = [];
        for (const amount of bids) {
          const cipher = await fhevm
            .createEncryptedInput(child(1), child(2 + handles.length))
            .add32(amount)
            .encrypt();
          handles.push(cipher.handles[0]);
          proofs.push(cipher.inputProof);
        }
        const factory = await ethers.getContractFactory("RoundTrace");
        const { data } = await factory.getDeployTransaction(handles, proofs);
        const result = await ethers.provider.call({ from: user.address, data });
        const digest = ethers.keccak256(
          ethers.AbiCoder.defaultAbiCoder().encode(
            ["bytes32[3]", "bytes[3]"],
            [handles, proofs],
          ),
        );
        const report = decodeTrace(result, digest);
        assert.deepEqual(report.fields, { bids: 6, settlement: 6, claims: 12 });
        assert.equal(Object.keys(report.gas).length, 8);
        assert.ok(
          report.gas.settle > 0 &&
            report.gas.claim3 > 0 &&
            report.gas.deploy > 0,
        );
        assert.equal(await ethers.provider.getCode(root), "0x");
        assert.equal(await ethers.provider.getCode(child(1)), "0x");
        const bad = await factory.getDeployTransaction(handles, [
          proofs[2],
          proofs[0],
          proofs[1],
        ]);
        await assert.rejects(
          ethers.provider.call({ from: user.address, data: bad.data }),
        );
      },
    );
  }
});
