import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CircleCheck,
  Clock3,
  Download,
  Fingerprint,
  RefreshCw,
  X,
  TriangleAlert,
} from "lucide-react";
import { testnet } from "./testnet.mts";
import { rehearsalQuery } from "./guidedUrl.mts";
import type { CheckStep, BrowserResult } from "./browserProbe";
import "./browserCheck.css";

type Translate = (en: string, zh: string) => string;
type State =
  | { status: "idle" | "cancelled" }
  | { status: "running"; step: CheckStep }
  | { status: "failed"; step: CheckStep; timeout: boolean }
  | { status: "passed"; result: BrowserResult; seconds: number };

export function browserFailure(
  step: CheckStep,
  timeout: boolean,
  t: Translate,
) {
  if (timeout)
    return t(
      "The check timed out. Check your connection and retry. No transaction was sent.",
      "自检超时，请检查网络后重试。没有发送交易。",
    );
  if (step === "network")
    return t(
      "Could not confirm BSC Testnet. Check your connection and retry.",
      "未能确认 BSC 测试网连接，请检查网络后重试。",
    );
  if (step === "encrypt")
    return t(
      "No fresh proof was produced. Check that this browser can run WebAssembly and reach the Zama relayer, then retry.",
      "未能生成新证明。请检查浏览器能否运行 WebAssembly 并连接 Zama 中继服务，再重试。",
    );
  return t(
    "A proof was generated, but the testnet simulation did not pass. Please retry.",
    "已生成证明，但测试网模拟未通过，请重试。",
  );
}

export function SaveBrowserReport({
  report,
  t,
}: {
  report: BrowserResult;
  t: Translate;
}) {
  return (
    <a
      className="bt-download"
      download={`BlindLaunch-browser-${report.block}-${report.inputHash.slice(2, 10)}.json`}
      href={
        "data:application/json;charset=utf-8," +
        encodeURIComponent(JSON.stringify(report, null, 2))
      }
    >
      <Download /> {t("Save replay file", "保存复验文件")}
    </a>
  );
}

export function BrowserSteps({
  step,
  failed = false,
  t,
}: {
  step?: CheckStep;
  failed?: boolean;
  t: Translate;
}) {
  const steps: [CheckStep, string][] = [
    ["network", t("Testnet", "连接测试网")],
    ["encrypt", t("Fresh proof", "生成新证明")],
    ["simulate", t("Simulate claim", "模拟领取")],
  ];
  const at = step ? steps.findIndex(([s]) => step === s) : steps.length;
  return (
    <ol className="bt-steps">
      {steps.map(([k, name], i) => (
        <li
          key={k}
          className={
            i < at
              ? "bt-done"
              : i === at
                ? failed
                  ? "bt-error"
                  : "bt-now"
                : ""
          }
        >
          {i < at ? (
            <Check />
          ) : i === at ? (
            failed ? (
              <X />
            ) : (
              <RefreshCw className="spin" />
            )
          ) : (
            <Clock3 />
          )}
          {name}
        </li>
      ))}
    </ol>
  );
}

export default function BrowserCheck({
  t,
  disabled = false,
}: {
  t: Translate;
  disabled?: boolean;
}) {
  const [state, set] = useState<State>({ status: "idle" });
  const [seconds, clock] = useState(0);
  const job = useRef<AbortController | null>(null);
  const active = state.status === "running";
  const passed = state.status === "passed";
  const failed = state.status === "failed";
  function cancel() {
    job.current?.abort();
    job.current = null;
    set({ status: "cancelled" });
  }
  useEffect(
    () => () => {
      job.current?.abort();
      job.current = null;
    },
    [],
  );
  useEffect(() => {
    if (disabled && job.current) cancel();
  }, [disabled]);
  async function start() {
    if (disabled || job.current) return;
    let step: CheckStep = "network";
    const work = new AbortController();
    job.current = work;
    const started = performance.now();
    const elapsed = () => Math.floor((performance.now() - started) / 1000);
    clock(0);
    set({ status: "running", step });
    const interval = window.setInterval(() => clock(elapsed()), 1000);
    const timeout = window.setTimeout(() => {
      if (job.current !== work) return;
      work.abort();
      job.current = null;
      set({ status: "failed", step, timeout: true });
    }, 240000);
    const stop = () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
    work.signal.addEventListener("abort", stop, { once: true });
    try {
      const { checkBrowser } = await import("./browserProbe");
      work.signal.throwIfAborted();
      const result = await checkBrowser(work.signal, (next) => {
        if (work.signal.aborted) return;
        step = next;
        set({ status: "running", step });
      });
      if (!work.signal.aborted)
        set({ status: "passed", result, seconds: elapsed() });
    } catch {
      if (!work.signal.aborted) set({ status: "failed", step, timeout: false });
    } finally {
      stop();
      if (job.current === work) job.current = null;
    }
  }
  return (
    <section className="browser-test" aria-labelledby="browser-title">
      <div className="bt-body">
        <div className="bt-title">
          {passed ? (
            <CircleCheck />
          ) : failed ? (
            <TriangleAlert />
          ) : (
            <Fingerprint />
          )}
          <h2 id="browser-title">
            {passed
              ? t("Browser encryption passed", "浏览器加密自检通过")
              : t("Browser encryption check", "浏览器加密自检")}
          </h2>
          {!active && !passed && !failed && (
            <span>{t("Optional", "可选")}</span>
          )}
        </div>
        <div role="status" aria-live="polite">
          {(active || failed || passed) && (
            <BrowserSteps
              t={t}
              step={active || failed ? state.step : undefined}
              failed={failed}
            />
          )}
          {failed ? (
            <p className="bt-error">
              {browserFailure(state.step, state.timeout, t)}
            </p>
          ) : passed ? (
            <div className="bt-result">
              <p>
                {t(
                  "This browser encrypted the 1,800-credit sample. The simulation passed. No bid was submitted and wallet decryption is still untested.",
                  "浏览器已加密 1,800 积分样例，模拟通过。你还没有提交这笔认购，也没有用钱包解密。",
                )}
              </p>
              <a
                href={testnet.explorer + "block/" + state.result.block}
                target="_blank"
                rel="noreferrer"
              >
                #{state.result.block}
                <ArrowUpRight />
              </a>
              <span>
                {state.seconds}
                {t("s", " 秒")}
              </span>
              <SaveBrowserReport report={state.result} t={t} />
              <details>
                <summary>{t("Input hash", "输入哈希")}</summary>
                <code>{state.result.inputHash}</code>
              </details>
              <small>
                <a href={rehearsalQuery} target="_blank" rel="noreferrer">
                  {t("Open the rehearsal page", "打开免钱包演练页")}{" "}
                  <ArrowUpRight />
                </a>{" "}
                {t(
                  "and choose Open report to replay the saved file.",
                  "选择「打开报告」，即可复验保存的文件。",
                )}
              </small>
            </div>
          ) : active ? (
            <p>
              {t(
                "Keep this tab open. The first proof can take a few minutes.",
                "请保持页面打开，首次生成证明可能需要几分钟。",
              )}
            </p>
          ) : (
            <p>
              {state.status === "cancelled" &&
                t("Check stopped. ", "已停止自检。")}
              {t(
                "Encrypt a public 1,800-credit sample with Zama and simulate it on BSC Testnet. No wallet or gas needed.",
                "用 Zama 重新加密 1,800 积分公开样例，在 BSC 测试网模拟执行。无需钱包，不消耗测试币。",
              )}
            </p>
          )}
        </div>
      </div>
      <div className="bt-actions">
        {passed && (
          <button
            className="bt-continue"
            disabled={disabled}
            type="button"
            onClick={() => {
              const target =
                document.querySelector<HTMLElement>(".setup-panel");
              target?.focus({ preventScroll: true });
              target?.scrollIntoView({ block: "start" });
            }}
          >
            {t("Back to wallet steps", "返回钱包操作区")}
          </button>
        )}
        <button
          type="button"
          onClick={active ? cancel : start}
          disabled={disabled}
          className="bt-action"
        >
          {active ? (
            <>
              <X />
              {t("Cancel", "取消")}
              <span aria-hidden="true">{seconds}s</span>
            </>
          ) : passed ? (
            <>
              <RefreshCw />
              {t("Run again", "再测一次")}
            </>
          ) : failed ? (
            t("Retry check", "重试自检")
          ) : (
            t("Test this browser", "开始自检")
          )}
        </button>
      </div>
    </section>
  );
}
