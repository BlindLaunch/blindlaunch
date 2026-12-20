import { useEffect, useRef, useState } from "react";
import type { ReviewProgress } from "./trace.mts";
import {
  countReadings,
  encodeReview,
  readReview,
  maxReviewSize,
  type Reports,
  type ReviewTarget,
} from "./reviewFile.mts";
import { operations } from "./traceKeys.mts";

type Translate = (en: string, zh: string) => string;
type Reference = { source: "file" | "tab"; target: ReviewTarget };
const storageKey = "blindlaunch.97.review.v1";

function restore(): Reference | undefined {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) return { source: "tab", target: readReview(raw) };
  } catch {
    /* Storage can be blocked or hold data from a different build. */
  }
}
export type Review = ReturnType<typeof useReview>;

export function useReview(visible: boolean) {
  const [reports, save] = useState<Reports>();
  const [reference, setReference] = useState<Reference | undefined>(restore);
  const [comparison, setComparison] = useState<{
    pinned: boolean;
    block: number;
    matched: number;
    readings: number[][];
  }>();
  const [invalid, setInvalid] = useState(false);
  const [opening, setOpening] = useState(false);
  const [progress, update] = useState<ReviewProgress>();
  const [failed, fail] = useState<ReturnType<typeof cause>>();
  const [previous, markPrevious] = useState(false);
  const job = useRef<AbortController | null>(null);
  function cancel() {
    job.current?.abort();
    job.current = null;
    update(undefined);
    setOpening(false);
  }
  useEffect(() => {
    if (!visible) cancel();
    return () => job.current?.abort();
  }, [visible]);
  function dismiss() {
    if (job.current) return;
    if (reference?.source === "tab") {
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        /* Tab storage is optional. */
      }
    }
    setReference(undefined);
    setInvalid(false);
    fail(undefined);
  }
  async function open(file: File) {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setOpening(true);
    setReference(undefined);
    setInvalid(false);
    fail(undefined);
    try {
      if (file.size > maxReviewSize) throw Error("INVALID_REPORT");
      const text = await file.text();
      controller.signal.throwIfAborted();
      setReference({ source: "file", target: readReview(text) });
    } catch {
      if (!controller.signal.aborted) setInvalid(true);
    } finally {
      if (job.current === controller) {
        job.current = null;
        setOpening(false);
      }
    }
  }
  async function execute(target?: ReviewTarget) {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    fail(undefined);
    markPrevious(!!reports);
    setInvalid(false);
    update({ step: "connecting", block: target?.block });
    try {
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(60000),
      ]);
      const { runReview } = await import("./trace.mts");
      signal.throwIfAborted();
      const next = await runReview(
        signal,
        (p) => {
          if (!signal.aborted) update(p);
        },
        target,
      );
      signal.throwIfAborted();
      save(next);
      setComparison(
        reference
          ? {
              pinned: !!target,
              block: reference.target.block,
              readings: reference.target.readings,
              matched: countReadings(reference.target, next.trace.rounds),
            }
          : undefined,
      );
      setReference(undefined);
      try {
        sessionStorage.setItem(storageKey, encodeReview(next));
      } catch {
        /* The current result and manual download still work. */
      }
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
  return {
    reports,
    progress,
    failed,
    previous,
    run: () => execute(),
    cancel,
    open,
    opening,
    invalid,
    reference,
    dismiss,
    comparison,
    replay: () => reference && execute(reference.target),
  };
}

function cause(error: unknown) {
  if (error instanceof Error) {
    if (error.name === "TimeoutError") return "timeout";
    if (error.message === "HISTORY") return "history";
    if (error.message === "BLOCK_MISMATCH") return "block";
    if (error.message === "GAS_MISMATCH") return "gas";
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
    case "history":
      return t(
        "Historical state unavailable. Compare at the latest block instead.",
        "节点缺少该区块的历史状态，可选择在最新区块对照。",
      );
    case "block":
      return t(
        "The node returned a different block or hash.",
        "节点返回的区块高度或哈希与记录不符。",
      );
    case "gas":
      return t(
        "The replay produced different gas readings.",
        "原区块复跑的 Gas 读数与报告不符。",
      );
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
