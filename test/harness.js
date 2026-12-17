const assert = require("node:assert/strict");
const { ethers, fhevm } = require("hardhat");

describe("Read-only verification harness", function () {
  it("runs three claims and checks all receipt fields inside a single call", async function () {
    const [user] = await ethers.getSigners();
    const root = ethers.getCreateAddress({
      from: user.address,
      nonce: await user.getNonce(),
    });
    const child = (nonce) => ethers.getCreateAddress({ from: root, nonce });
    const handles = [],
      proofs = [];
    for (const amount of [600, 2400, 1800]) {
      const cipher = await fhevm
        .createEncryptedInput(child(1), child(handles.length + 2))
        .add32(amount)
        .encrypt();
      handles.push(cipher.handles[0]);
      proofs.push(cipher.inputProof);
    }
    const factory = await ethers.getContractFactory("CallProbe");
    const { data } = await factory.getDeployTransaction(handles, proofs);
    const code = await ethers.provider.call({ from: user.address, data });
    const {
      deployedBytecode,
    } = require("../artifacts/contracts/test/CallProbe.sol/CallProbe.json");
    assert.equal(ethers.keccak256(code), ethers.keccak256(deployedBytecode));
    assert.equal(await ethers.provider.getCode(root), "0x");
    assert.equal(await ethers.provider.getCode(child(1)), "0x");
    const wrong = await factory.getDeployTransaction(handles, [
      proofs[1],
      proofs[0],
      proofs[2],
    ]);
    await assert.rejects(
      ethers.provider.call({ from: user.address, data: wrong.data }),
    );
  });
});
