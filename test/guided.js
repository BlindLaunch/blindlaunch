const assert = require("node:assert/strict");
const revertedWith = require("./reverts");
const { ethers, fhevm, network } = require("hardhat");
const { FhevmType } = require("@fhevm/hardhat-plugin");
describe("GuidedLaunch with two public examples", function () {
  let sale, address, alice, bob;
  beforeEach(async function () {
    [alice, bob] = await ethers.getSigners();
    sale = await ethers.deployContract("GuidedLaunch");
    await sale.waitForDeployment();
    address = await sale.getAddress();
  });
  async function bid(signer, quantity) {
    const encrypted = await fhevm
      .createEncryptedInput(address, signer.address)
      .add32(quantity)
      .encrypt();
    await sale.connect(signer).join(encrypted.handles[0], encrypted.inputProof);
  }
  it("labels the example mode and keeps the third seat open until expiry", async function () {
    assert.equal(await sale.GUIDED(), true);
    assert.notEqual(await sale.seats(0), await sale.seats(1));
    assert.equal(await sale.count(), 2n);
    await assert.rejects(sale.settle(), revertedWith(sale, "NotReady"));
    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(await sale.deadline()),
    ]);
    await assert.rejects(bid(alice, 1800), revertedWith(sale, "Closed"));
    await sale.settle();
    await assert.rejects(sale.claim(), revertedWith(sale, "CannotClaim"));
  });
  for (const [input, allocated] of [
    [1800, 1200],
    [500, 500],
    [3000, 1200],
  ]) {
    it(
      "settles and privately reconciles " + input + " using one wallet",
      async function () {
        await bid(alice, input);
        await assert.rejects(bid(bob, 600), revertedWith(sale, "Closed"));
        await sale.settle();
        await sale.claim();
        await assert.rejects(sale.claim(), revertedWith(sale, "CannotClaim"));
        const t = await sale.tickets(alice.address);
        for (const [name, expected] of Object.entries({
          bid: input,
          allocation: allocated,
          refund: input - allocated,
          credits: 3000 - allocated,
        })) {
          assert.equal(
            await fhevm.userDecryptEuint(
              FhevmType.euint32,
              t[name],
              address,
              alice,
            ),
            BigInt(expected),
          );
          await assert.rejects(
            fhevm.userDecryptEuint(FhevmType.euint32, t[name], address, bob),
            /allow|authori|permission|access/i,
          );
        }
      },
    );
  }
});
