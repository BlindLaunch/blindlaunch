export type ReadNotice = "stopped" | "wallet" | "away" | "expired";
export type ReadStep = {
  phase: "check" | "permit" | "resume" | "decrypt";
  stop: () => void;
  resume?: () => void;
  deadline?: number;
};

// A wallet may need to open another tab for the signature. Never start
// decryption on return without a fresh gesture if that happened.
export function beginReceiptRead(
  signal: AbortSignal,
  show: (step: ReadStep) => void,
  stop: (reason: ReadNotice) => void,
) {
  let phase: ReadStep["phase"] = "check";
  let switched = false;
  function enter(
    next: ReadStep["phase"],
    resume?: () => void,
    deadline?: number,
  ) {
    signal.throwIfAborted();
    phase = next;
    show({
      phase,
      resume,
      deadline,
      stop: () => stop(phase === "permit" ? "wallet" : "stopped"),
    });
  }
  function visibility() {
    if (!document.hidden) return;
    if (phase === "permit") switched = true;
    else if (phase !== "resume") stop("away");
  }
  const leave = () => stop("away");
  const cleanup = () => {
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("pagehide", leave);
    signal.removeEventListener("abort", cleanup);
  };
  enter("check");
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pagehide", leave);
  signal.addEventListener("abort", cleanup, { once: true });

  return {
    cleanup,
    beforeSignature() {
      visibility();
      enter("permit");
    },
    async afterSignature() {
      signal.throwIfAborted();
      if (switched || document.hidden) {
        // No plaintext has been requested. This is a local UI timeout only.
        const deadline = Date.now() + 60000;
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => stop("expired"), 60000);
          function abort() {
            clearTimeout(timer);
            reject(signal.reason);
          }
          signal.addEventListener("abort", abort, { once: true });
          enter(
            "resume",
            () => {
              if (document.hidden || signal.aborted) return;
              if (Date.now() >= deadline) return stop("expired");
              clearTimeout(timer);
              signal.removeEventListener("abort", abort);
              resolve();
            },
            deadline,
          );
        });
      }
      enter("decrypt");
      visibility();
      signal.throwIfAborted();
    },
  };
}
export type ReceiptRead = ReturnType<typeof beginReceiptRead>;
