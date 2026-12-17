import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronRight,
  Download,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import recorded from "../fixtures/trace.json";
import { fmt } from "./model";
import { operations, stages } from "./traceKeys.mts";
import type { TraceReport } from "./trace.mts";
import "./trace.css";

type Translate = (en: string, zh: string) => string;

export default function Trace({
  t,
  visible,
  showBids,
}: {
  t: Translate;
  visible: boolean;
  showBids: () => void;
}) {
  const [live, update] = useState<TraceReport>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [selected, select] = useState(0);
  const job = useRef<AbortController | null>(null);
  function cancel() {
    job.current?.abort();
    job.current = null;
    setPending(false);
  }
  useEffect(() => {
    if (!visible) cancel();
    return () => job.current?.abort();
  }, [visible]);
  async function run() {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setError(false);
    setPending(true);
    try {
      const { runTrace } = await import("./trace.mts");
      controller.signal.throwIfAborted();
      const result = await runTrace(controller.signal);
      if (!controller.signal.aborted) update(result);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (job.current === controller) {
        job.current = null;
        setPending(false);
      }
    }
  }
  if (!visible) return null;
  const report = live ?? recorded;
  const [a, b] = report.rounds;
  const labels = [
    t("After bids", "认购后"),
    t("After settlement", "结算后"),
    t("After claims", "领取后"),
  ];
  const details = [
    t(
      "Each seat has an encrypted bid and a remaining balance. The allocation and refund have no handles yet.",
      "每个席位已有加密的出价和余额。尚未生成份额和退款的密文标识。",
    ),
    t(
      "Settlement sets the cap. The same two fields per seat are checked again. Allocation and refund remain unset.",
      "结算生成分配上限。再次检查每席的出价和余额，份额和退款仍未生成。",
    ),
    t(
      "Each receipt now has a bid, allocation, refund and updated balance. The earlier balance can still have its original grants.",
      "每份回执包含出价、份额、退款和更新后的余额。原余额的既有权限仍可能保留。",
    ),
  ];
  const roles = [
    t("Holder", "持有人"),
    t("Sale contract", "发行合约"),
    t("Other two seats", "另两席"),
    t("Public decryption", "公开解密"),
  ];
  const steps = [
    t("Deploy", "部署"),
    ...["1", "2", "3"].map((n) => t("Bid ", "认购 ") + n),
    t("Settle", "结算"),
    ...["1", "2", "3"].map((n) => t("Claim ", "领取 ") + n),
  ];
  const max = Math.max(...operations.flatMap((op) => [a.gas[op], b.gas[op]]));
  const same = operations.filter((op) => a.gas[op] === b.gas[op]).length;
  return (
    <div className="trace">
      <section className="pair-intro">
        <div>
          <div className="kicker">
            <Activity />
            BSC TESTNET · {t("READ ONLY", "只读模拟")}
          </div>
          <h1>{t("Different fills. Same gas?", "份额不同，Gas 会变吗？")}</h1>
          <p>
            {t(
              "The last bidder receives 1,200 NOVA in A and 1,000 in B in the local model. Replay both encrypted examples at one block to compare access and gas.",
              "本地模型中，最后一席在 A 轮分得 1,200 份，B 轮分得 1,000 份。在同一区块重跑两组加密样例，对比权限与 Gas。",
            )}
          </p>
        </div>
        <button className="primary" onClick={pending ? cancel : run}>
          {pending ? (
            <>
              <RefreshCw className="spin" />
              {t("Cancel check", "停止复核")}
              <X />
            </>
          ) : (
            <>
              <RefreshCw />
              {t("Run on BSC Testnet", "在测试网重跑")}
            </>
          )}
        </button>
      </section>
      <div className="trace-source">
        <div role="status" aria-live="polite">
          <b className={live ? "fresh" : ""}>
            {live
              ? t("Last successful run", "最近成功记录")
              : t("Saved example", "已保存样例")}
          </b>
          <a
            target="_blank"
            rel="noreferrer"
            href={"https://testnet.bscscan.com/block/" + report.block}
          >
            #{report.block}
            <ArrowUpRight />
          </a>
          {pending && (
            <span>{t("Checking a new block…", "正在核对新区块…")}</span>
          )}
        </div>
        <a
          download={"BlindLaunch-trace-" + report.block + ".json"}
          href={
            "data:application/json;charset=utf-8," +
            encodeURIComponent(JSON.stringify(report, null, 2))
          }
        >
          <Download />
          {t("Save report", "保存报告")}
        </a>
      </div>
      {error && (
        <p className="trace-failure" role="alert">
          {t(
            "New check failed. The previous report is still shown. Check your connection or retry.",
            "本次复核未通过，仍在显示先前的报告。请检查网络后重试。",
          )}
        </p>
      )}
      <div className="grid">
        <section className="panel access-panel">
          <div className="title">
            <h2>{t("Who has access?", "谁有访问权限？")}</h2>
            <ShieldCheck />
          </div>
          <p>
            {t(
              "Select a stage to see which encrypted fields were checked across both rounds.",
              "选择阶段，查看两轮中核验过的加密字段。",
            )}
          </p>
          <div className="trace-stages">
            {stages.map((stage, i) => (
              <button
                key={stage}
                aria-pressed={selected === i}
                onClick={() => select(i)}
              >
                <span className="stage-num">0{i + 1}</span>
                {labels[i]}
                <span className="observed">
                  <Check />
                  {a.fields[stage] + b.fields[stage]} {t("checks", "项")}
                </span>
              </button>
            ))}
          </div>
          <div className="trace-detail" aria-live="polite">
            <p>{details[selected]}</p>
            {roles.map((label, i) => (
              <div key={i}>
                <span>{label}</span>
                <b>
                  {i < 2
                    ? t("Granted", "已授权")
                    : i === 2
                      ? t("Neither granted", "均未授权")
                      : t("Off", "已关闭")}
                </b>
              </div>
            ))}
          </div>
          <small>
            {t(
              "Repeated fields count again at each stage. The checks inspect permissions without decrypting any amount.",
              "同一字段跨阶段重复计数。这里只核验权限，不解密金额。",
            )}
          </small>
        </section>
        <section className="panel gas-panel">
          <div className="title">
            <h2>{t("Gas by step", "分步 Gas 消耗")}</h2>
            <span className="pill">
              {same} / 8 {t("equal", "相同")}
            </span>
          </div>
          <table
            aria-label={t(
              "EVM gas in two simulated rounds",
              "两轮模拟 EVM Gas 消耗",
            )}
          >
            <thead>
              <tr>
                <th>{t("Step", "步骤")}</th>
                <th>{t("Round A", "A 轮")}</th>
                <th>{t("Round B", "B 轮")}</th>
              </tr>
            </thead>
            <tbody>
              {operations.map((op, i) => (
                <tr key={op}>
                  <th scope="row">{steps[i]}</th>
                  {[a, b].map((round, k) => (
                    <td key={k}>
                      <span>{fmt(round.gas[op])}</span>
                      <i
                        aria-hidden="true"
                        style={{ width: (round.gas[op] / max) * 100 + "%" }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{t("Sum", "合计")}</th>
                <td>{fmt(a.sum)}</td>
                <td>{fmt(b.sum)}</td>
              </tr>
            </tfoot>
          </table>
          <small>
            {t(
              "Each round runs in a single call with shared state and helper contracts. Gas for separate transactions may differ. These results apply to this pair only.",
              "每轮在一次调用内运行，包含辅助合约调用并共享已访问的状态。分笔交易的费用可能不同。结果仅限本次样例。",
            )}
          </small>
          <button className="trace-link" onClick={showBids}>
            {t("Compare the two order books", "对照两轮认购簿")}
            <ChevronRight />
          </button>
        </section>
      </div>
    </div>
  );
}
