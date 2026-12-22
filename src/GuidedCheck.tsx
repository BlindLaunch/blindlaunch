import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  CircleCheck,
  Download,
  Play,
  RefreshCw,
  X,
} from "lucide-react";
import type { GuidedReport } from "./guidedReplay.mts";
import { testnet } from "./testnet.mts";
import { guidedLink, rehearsalQuery } from "./guidedUrl.mts";

type Translate = (en: string, zh: string) => string;
type Status = "idle" | "running" | "unavailable" | "mismatch" | GuidedReport;

// The parent keys this by public example and removes it during a wallet action.
export default function GuidedCheck({ bid, t }: { bid: number; t: Translate }) {
  const [status, set] = useState<Status>("idle");
  const active = useRef<AbortController | null>(null);
  const busy = status === "running";
  const report = typeof status === "object" ? status : undefined;
  useEffect(() => () => active.current?.abort(), []);

  async function run() {
    if (active.current) return;
    const job = new AbortController();
    active.current = job;
    set("running");
    const timer = window.setTimeout(() => {
      if (active.current !== job) return;
      active.current = null;
      job.abort();
      set("unavailable");
    }, 40000);
    job.signal.addEventListener("abort", () => window.clearTimeout(timer), {
      once: true,
    });
    try {
      const { rehearseGuided } = await import("./guidedReplay.mts");
      const result = await rehearseGuided(bid, job.signal);
      if (!job.signal.aborted) set(result);
    } catch (e) {
      if (job.signal.aborted) return;
      const mismatch =
        e instanceof Error &&
        ["SAMPLE", "RUNTIME", "CALL_REVERTED", "REORG", "CHAIN"].includes(
          e.message,
        );
      set(mismatch ? "mismatch" : "unavailable");
    } finally {
      window.clearTimeout(timer);
      if (active.current === job) active.current = null;
    }
  }

  function cancel() {
    active.current?.abort();
    active.current = null;
    set("idle");
  }

  return (
    <div className="guided-check">
      <div role="status" aria-atomic="true">
        {report ? (
          <div className="guided-result">
            <details>
              <summary>
                <CircleCheck />
                {t("Claim and permissions verified", "领取和回执权限已核验")}
                <ChevronDown />
              </summary>
              <p>
                {t(
                  "The bid, allocation, refund and credit balance each passed the same checks.",
                  "已逐项核对认购额、分配、退款和积分余额的访问权限。",
                )}
              </p>
              <dl>
                <div>
                  <dt>{t("Bidder and sale contract", "认购者和发行合约")}</dt>
                  <dd>{t("Granted", "已授权")}</dd>
                </div>
                <div>
                  <dt>{t("Both example seats", "两个样例席位")}</dt>
                  <dd>{t("No grant", "未授权")}</dd>
                </div>
                <div>
                  <dt>{t("Public decryption", "公开解密")}</dt>
                  <dd>{t("Off", "未开启")}</dd>
                </div>
              </dl>
            </details>
            <div>
              <a
                href={testnet.explorer + "block/" + report.block}
                target="_blank"
                rel="noreferrer"
              >
                #{report.block} <ArrowUpRight />
              </a>
              <a
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(JSON.stringify(report, null, 2))
                }
                download={`BlindLaunch-guided-${bid}-${report.block}.json`}
              >
                <Download /> {t("Save report", "保存报告")}
              </a>
            </div>
            <p>
              {t(
                "Read-only run. The amounts above are local estimates. No receipt was decrypted.",
                "只读模拟，未解密回执。上方金额为本地试算结果。",
              )}
            </p>
          </div>
        ) : status === "mismatch" || status === "unavailable" ? (
          <p className="guided-error">
            {status === "mismatch"
              ? t(
                  "The sample, simulated contract or block failed verification. Try again.",
                  "样例、模拟合约或区块未通过核验，请重试。",
                )
              : t(
                  "Testnet check unavailable. The local preview still works.",
                  "暂时无法完成测试网演练，仍可在本地试算。",
                )}
          </p>
        ) : (
          <p>
            {busy
              ? t(
                  "Checking the encrypted bid, settlement, claim and receipt access…",
                  "正在核验加密认购、结算、领取和回执权限…",
                )
              : t(
                  "Replay a fixed encrypted bid through settlement and claim on BSC Testnet. No wallet or gas needed.",
                  "用内置加密样例在 BSC 测试网模拟认购、结算与领取。无需钱包，不花测试币。",
                )}
          </p>
        )}
      </div>
      <button type="button" onClick={busy ? cancel : run}>
        {busy ? (
          <>
            <RefreshCw className="spin" />
            {t("Cancel check", "取消演练")}
            <X />
          </>
        ) : report ? (
          <>
            <RefreshCw />
            {t("Run again", "重新演练")}
          </>
        ) : (
          <>
            <Play />
            {status === "idle"
              ? t("Rehearse on testnet", "开始测试网演练")
              : t("Retry rehearsal", "重试演练")}
          </>
        )}
      </button>
      {!busy && (
        <a
          className="guided-open"
          href={report ? guidedLink(report) : rehearsalQuery}
          target="_blank"
          rel="noreferrer"
        >
          {report
            ? t("Replay or share this run", "复验或分享本次演练")
            : t("Open a saved report", "打开已保存的演练报告")}{" "}
          <ArrowUpRight />
        </a>
      )}
    </div>
  );
}
