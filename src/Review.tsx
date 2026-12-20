import { useEffect, useRef, useState } from "react";
import type { ReviewProgress, runReview } from "./trace.mts";
import { operations } from "./traceKeys.mts";

type Translate = (en: string, zh: string) => string;
type Reports = Awaited<ReturnType<typeof runReview>>;
export type Review = ReturnType<typeof useReview>;

export function useReview(visible: boolean) {
  const [reports, save] = useState<Reports>();
  const [progress, update] = useState<ReviewProgress>();
  const [failed, fail] = useState<ReturnType<typeof cause>>();
  const [previous, markPrevious] = useState(false);
  const job = useRef<AbortController | null>(null);
  function cancel() {
    job.current?.abort();
    job.current = null;
    update(undefined);
  }
  useEffect(() => {
    if (!visible) cancel();
    return () => job.current?.abort();
  }, [visible]);
  async function run() {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    fail(undefined);
    markPrevious(!!reports);
    update({ step: "connecting" });
    try {
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(60000),
      ]);
      const { runReview } = await import("./trace.mts");
      signal.throwIfAborted();
      const next = await runReview(signal, (p) => {
        if (!signal.aborted) update(p);
      });
      signal.throwIfAborted();
      save(next);
      markPrevious(false);
    } catch (error) {
      if (!controller.signal.aborted) fail(cause(error));
    } finally {
      if (job.current === controller) {
        job.current = null;
        update(undefined);
      }
    }
  }
  return { reports, progress, failed, previous, run, cancel };
}

function cause(error: unknown) {
  if (error instanceof Error) {
    if (error.name === "TimeoutError") return "timeout";
    if (error.message === "REORG") return "reorg";
    if (error.message === "RPC" || error instanceof TypeError) return "network";
  }
  return "incomplete";
}

export function reviewFailure(
  reason: NonNullable<Review["failed"]>,
  t: Translate,
) {
  switch (reason) {
    case "timeout":
      return t("The check timed out.", "本次复核超时。");
    case "reorg":
      return t("The block changed during the check.", "复核期间区块发生变化。");
    case "network":
      return t("Could not reach a testnet node.", "测试网节点连接失败。");
    case "incomplete":
      return t("The results could not be verified.", "本次结果未通过核验。");
  }
}

export function matchingSteps(rounds: { gas: Record<string, number> }[]) {
  const [a, b] = rounds;
  return operations.filter((op) => a.gas[op] === b.gas[op]).length;
}

export function ReviewStatus({
  progress,
  t,
}: {
  progress: ReviewProgress;
  t: Translate;
}) {
  const labels = {
    connecting: t("Finding a testnet block", "正在连接测试网"),
    claims: t("Checking six claims", "正在核验六次领取"),
    meter: t(
      "Checking permissions and measuring gas",
      "正在核验权限并测量 Gas",
    ),
    confirm: t("Confirming the block hash", "正在确认区块哈希"),
  };
  const steps = Object.keys(labels);
  const current = steps.indexOf(progress.step);
  return (
    <div className="review-progress" role="status">
      <span>
        {current + 1} / {steps.length}
      </span>
      <b>{labels[progress.step]}</b>
      {progress.block !== undefined && <span>#{progress.block}</span>}
      <div aria-hidden="true">
        {steps.map((key, i) => (
          <i key={key} className={i <= current ? "active" : ""} />
        ))}
      </div>
    </div>
  );
}
