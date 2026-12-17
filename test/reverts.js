// Hardhat can display only the four-byte selector after a clean build.
// All sale errors checked here have zero arguments.
module.exports = function revertedWith(contract, name) {
  const expected = contract.interface.encodeErrorResult(name, []);
  return (error) => {
    if (typeof error.data === "string") return error.data === expected;
    if (typeof error.data?.data === "string")
      return error.data.data === expected;
    return (
      error.message.includes("return data: " + expected + ")") ||
      error.message.includes(name + "()")
    );
  };
};
