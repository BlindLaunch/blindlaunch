import { useState, useEffect, useRef } from "react";
import type { PublicRound } from "./publicRound.mts";

type Snapshot = { addr: string; round?: PublicRound; error?: string };

// Invitations share one read between the header and the public inspector.
// This state never supplies a signer, a private ticket or a write decision.
export function usePublicRound(addr: string, follow = false) {
  const [snapshot, set] = useState<Snapshot>();
  const [request, bump] = useState(0);
  const [draft, edit] = useState<{ addr: string; value: string }>();
  const [formError, fail] = useState("");
  const [pending, working] = useState(false);
  const input = draft?.addr === addr ? draft.value : addr;
  const dirty = input !== addr;
  const last = useRef<PublicRound | undefined>(undefined);
  useEffect(() => {
    last.current = undefined;
    edit(undefined);
    fail("");
  }, [addr]);
  useEffect(() => {
    if (!addr || dirty) {
      working(false);
      set(undefined);
      return;
    }
    let dead = false;
    let task: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      if (dead || task) return;
      clearTimeout(timer);
      const job = new AbortController();
      task = job;
      working(true);
      const cutoff = setTimeout(() => job.abort(), 20000);
      try {
        const { inspectRound } = await import("./publicRound.mts");
        job.signal.throwIfAborted();
        const round = await inspectRound(addr, job.signal);
        job.signal.throwIfAborted();
        const prior = last.current;
        if (
          prior &&
          (round.block < prior.block ||
            round.timestamp < prior.timestamp ||
            (round.block === prior.block &&
              round.blockHash !== prior.blockHash))
        )
          throw Error("STALE");
        last.current = round;
        set({ addr, round });
        if (follow && !(round.settled && round.claims === round.eligible)) {
          const remaining = round.deadline - round.timestamp;
          const seconds =
            round.seats.length < 3 && remaining > 0
              ? Math.min(remaining, 20)
              : 20;
          timer = setTimeout(() => {
            if (!document.hidden) void check();
          }, seconds * 1000);
        }
      } catch (e) {
        if (!dead)
          set({
            addr,
            error: job.signal.aborted
              ? "RPC"
              : e instanceof Error
                ? e.message
                : "RPC",
          });
      } finally {
        clearTimeout(cutoff);
        task = undefined;
        if (!dead) working(false);
      }
    }
    function onReturn() {
      if (!document.hidden) void check();
    }
    void check();
    if (follow) document.addEventListener("visibilitychange", onReturn);
    return () => {
      dead = true;
      clearTimeout(timer);
      task?.abort();
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [addr, request, dirty, follow]);
  const current = snapshot?.addr === addr && !dirty ? snapshot : undefined;
  const error = formError || current?.error || "";
  const round = error ? undefined : current?.round;
  const busy = pending || !!(addr && !dirty && !current);
  function refresh() {
    fail("");
    edit(undefined);
    bump((n) => n + 1);
  }
  return {
    input,
    dirty,
    busy,
    round,
    error,
    refresh,
    fail,
    setInput(value: string) {
      fail("");
      edit({ addr, value });
    },
  };
}
export type PublicView = ReturnType<typeof usePublicRound>;
