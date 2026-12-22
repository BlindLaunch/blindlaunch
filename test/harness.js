const assert = require("node:assert/strict");
const { ethers, fhevm } = require("hardhat");

describe("Read-only verification harness", function () {
  it("checks a guided claim without deploying or accepting a different input proof", async function () {
    const [user] = await ethers.getSigners();
    const root = ethers.getCreateAddress({
      from: user.address,
      nonce: await user.getNonce(),
    });
    const sale = ethers.getCreateAddress({ from: root, nonce: 1 });
    const input = await fhevm
      .createEncryptedInput(sale, root)
      .add32(1800)
      .encrypt();
    const other = await fhevm
      .createEncryptedInput(sale, root)
      .add32(900)
      .encrypt();
    const factory = await ethers.getContractFactory("GuidedCallProbe");
    const call = async (proof) => {
      const { data } = await factory.getDeployTransaction(
        input.handles[0],
        proof,
      );
      return ethers.provider.call({ from: user.address, data });
    };
    const {
      deployedBytecode,
    } = require("../artifacts/contracts/test/GuidedCallProbe.sol/GuidedCallProbe.json");
    assert.equal(await call(input.inputProof), deployedBytecode);
    await assert.rejects(call(other.inputProof));
    assert.equal(await ethers.provider.getCode(root), "0x");
    assert.equal(await ethers.provider.getCode(sale), "0x");
  });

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
