const assert = require("node:assert/strict");
const { ethers, fhevm } = require("hardhat");

describe("Read-only round inspector against the local FHEVM", function () {
  let watch;
  before(async () => {
    watch = await import("../src/publicRound.mts");
  });
  async function snapshot(contract) {
    const block = await ethers.provider.getBlock("latest");
    const to = await contract.getAddress();
    const report = await watch.readPublicRound(to, {
      block: block.number,
      blockHash: block.hash,
      code: (address) => ethers.provider.getCode(address, block.number),
      call: (tx) => ethers.provider.call({ ...tx, blockTag: block.number }),
    });
    assert.equal(report.blockHash, block.hash);
    assert.equal(report.address, to);
    return report;
  }
  for (const guided of [false, true]) {
    it(
      "checks " +
        (guided ? "guided" : "standard") +
        " state and never exports encrypted ticket data",
      async () => {
        const [user] = await ethers.getSigners();
        const sale = await ethers.deployContract(
          guided ? "GuidedLaunch" : "BlindLaunch",
        );
        await sale.waitForDeployment();
        const s = await snapshot(sale);
        assert.equal(s.guided, guided);
        assert.equal(s.eligible, 0);
        assert.equal(s.seats.length, guided ? 2 : 0);
        const cipher = await fhevm
          .createEncryptedInput(s.address, user.address)
          .add32(1800)
          .encrypt();
        await sale.join(cipher.handles[0], cipher.inputProof);
        const pending = await snapshot(sale);
        assert.equal(pending.claims, 0);
        assert.equal(pending.eligible, 1);
        if (!guided)
          await ethers.provider.send("evm_setNextBlockTimestamp", [
            pending.deadline,
          ]);
        await sale.settle();
        await sale.claim();
        const done = await snapshot(sale);
        assert.equal(done.claims, 1);
        assert.equal(done.settled, true);
        assert.deepEqual(done.seats.at(-1), {
          user: user.address,
          example: false,
          claimed: true,
        });
        const record = JSON.stringify(done);
        for (const field of ["bid", "allocation", "refund", "credits"]) {
          assert.ok(
            !record.includes((await sale.tickets(user.address))[field]),
          );
        }
      },
    );
  }
  it("refuses empty and unrelated contracts before calling them", async () => {
    const [user] = await ethers.getSigners();
    await assert.rejects(snapshot(user), /NO_SALE/);
    const other = await ethers.deployContract("ExampleSeat");
    await other.waitForDeployment();
    await assert.rejects(snapshot(other), /UNKNOWN_SALE/);
    for (const label of [
      "abc",
      ethers.ZeroAddress,
      "alice.eth",
      "https://example.com/",
    ])
      assert.throws(() => watch.normalizeSale(label), /BAD_ADDRESS/);
  });
});
