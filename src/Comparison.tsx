import { useState, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  Check,
  Eye,
  EyeOff,
  LockKeyhole,
  RefreshCw,
  Download,
  Fingerprint,
  X,
} from "lucide-react";
import { allocate, type Bids } from "./allocation.mts";
import { pair, targets } from "./fillRange.mts";
import FillChart, { TargetResult } from "./FillChart";
import { fmt, short } from "./model";
import type { runComparison } from "./paired.mts";
import "./evidence.css";
import "./comparison.css";
type Report = Awaited<ReturnType<typeof runComparison>>;
type Translate = (en: string, zh: string) => string;
const books = pair.map(allocate);

export default function Comparison({
  t,
  visible,
  simulate,
  showTrace,
}: {
  t: Translate;
  visible: boolean;
  simulate: (bids: Bids) => void;
  showTrace: () => void;
}) {
  const [revealed, show] = useState(false);
  const [target, pick] = useState<number>(1100);
  const [first, setFirst] = useState(pair[0][0]);
  const [previous, markPrevious] = useState(false);
  const [report, save] = useState<Report>();
  const [busy, working] = useState(false);
  const [failed, fail] = useState(false);
  const job = useRef<AbortController | null>(null);
  function cancel() {
    job.current?.abort();
    job.current = null;
    working(false);
  }
  useEffect(() => {
    if (!visible) cancel();
    return () => job.current?.abort();
  }, [visible]);
  async function compare() {
    if (job.current) return;
    const control = new AbortController();
    job.current = control;
    working(true);
    fail(false);
    if (report) markPrevious(true);
    try {
      const { runComparison } = await import("./paired.mts");
      control.signal.throwIfAborted();
      const result = await runComparison(control.signal);
      if (!control.signal.aborted) {
        save(result);
        markPrevious(false);
      }
    } catch {
      if (!control.signal.aborted) fail(true);
    } finally {
      if (job.current === control) {
        job.current = null;
        working(false);
      }
    }
  }
  if (!visible) return null;
  const [a, b] = books.map((book) => book.orders[2].allocation);
  const finding =
    target <= b
      ? t("Both rounds meet your target", "两轮都达标")
      : target <= a
        ? t("Only A meets your target", "只有 A 轮达标")
        : t("Neither round meets your target", "两轮都未达标");
  return (
    <div className="comparison">
      <section className="pair-intro">
        <div>
          <div className="kicker">
            <span className="dot" /> {t("PRIVACY EXPERIMENT", "隐私对照实验")}{" "}
            <span className="rule" /> A / B
          </div>
          <h1>
            {t(
              "Which round fills at least " + fmt(target) + " NOVA?",
              "哪轮能分到至少 " + fmt(target) + " 份 NOVA？",
            )}
          </h1>
          <p>
            {t(
              "You bid 1,800 for the last seat. Both rounds offer 3,000 NOVA and have 4,800 in demand. Can you tell before seeing the other bids?",
              "你在最后一席认购 1,800 份。两轮各发行 3,000 份，总需求都是 4,800 份。看不到前两笔金额，你能判断哪轮达标吗？",
            )}
          </p>
          <div
            className="target-pick"
            role="group"
            aria-label={t("Minimum fill", "最低份额")}
          >
            <span>{t("Minimum fill", "最低份额")}</span>
            {targets.map((n) => (
              <button
                key={n}
                aria-pressed={target === n}
                onClick={() => pick(n)}
              >
                {fmt(n)}
              </button>
            ))}
          </div>
        </div>
        <button
          className="primary"
          aria-pressed={revealed}
          onClick={() => {
            show(!revealed);
            setFirst(pair[0][0]);
          }}
        >
          {revealed ? <EyeOff /> : <Eye />}
          {revealed
            ? t("Hide examples", "隐藏示例金额")
            : t("Reveal examples", "揭晓两轮示例")}
        </button>
      </section>
      <div className="grid pair-books" aria-live="polite">
        {books.map((book, i) => {
          const delta = book.orders[2].allocation - target;
          return (
            <section key={i} className="panel">
              <div className="title">
                <h2>
                  <em aria-hidden="true">{i ? "B" : "A"}</em>
                  {t("Round ", "轮次 ")}0{i + 1}
                </h2>
                <span className="counter">
                  {t("Demand", "总需求")} · {fmt(book.demand)}
                </span>
              </div>
              {book.orders.map(({ bid }, j) => (
                <div key={j} className="compare-row">
                  <span>
                    {j === 2
                      ? t("Your bid", "你的认购")
                      : t("Seat ", "席位 ") + (j + 1)}
                  </span>
                  <div>
                    {revealed || j === 2 ? (
                      <i style={{ width: (bid / 3000) * 100 + "%" }} />
                    ) : (
                      <i className="concealed" />
                    )}
                  </div>
                  <b>
                    {revealed || j === 2 ? (
                      fmt(bid)
                    ) : (
                      <>
                        <LockKeyhole />
                        {t("Sealed", "密封")}
                      </>
                    )}
                  </b>
                </div>
              ))}
              <div className="compare-total">
                <span>
                  {t("Your allocation", "你的份额")}
                  <strong>
                    {revealed ? fmt(book.orders[2].allocation) : "?"}
                    <em> NOVA</em>
                  </strong>
                </span>
                <span>
                  {t("Refund", "退回积分")}
                  <strong>{revealed ? fmt(book.orders[2].refund) : "?"}</strong>
                </span>
              </div>
              {revealed && (
                <div className="book-decision">
                  <TargetResult delta={delta} t={t} />
                  <button onClick={() => simulate(pair[i])}>
                    {t("Try ", "试用 ")}
                    {i ? "B" : "A"}
                    {t(" in demo", " 轮")} <ArrowRight />
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <section className="explanation">
        <b aria-live="polite">
          {revealed
            ? finding
            : t("Why seal earlier bids?", "为什么要把前两笔认购保密？")}
        </b>
        <p>
          {revealed
            ? t(
                "In A, a 600-unit order fills first. The two remaining bidders split 2,400 equally. In B, all three orders exceed 1,000, so each gets 1,000.",
                "A 轮先满足 600 份小单，另两席平分剩下的 2,400 份，各得 1,200 份。B 轮三笔认购都超过 1,000 份，所以每席分得 1,000 份。",
              )
            : t(
                "With a public order book, the last bidder can calculate the outcome before entering. Earlier bidders never had that choice.",
                "订单金额公开时，最后入场的人能先算出分配结果，再决定是否参与。先入场的人没有这个选择。",
              )}
        </p>
        <small>
          {t(
            "Local examples only. Total demand is shown for this exercise. The contract keeps bid amounts and their sum private, but a receipt may reveal a range.",
            "仅用公开样例在本地计算。总需求只为讲解而展示，合约不公布认购金额或总需求。个人回执仍可能让人推断其他订单的范围。",
          )}
        </small>
      </section>
      {revealed && (
        <FillChart
          t={t}
          first={first}
          setFirst={setFirst}
          target={target}
          simulate={simulate}
        />
      )}
      <section className="pair-run panel">
        <div>
          <h2>
            {t("Replay A and B on BSC Testnet", "在 BSC 测试网复核 A、B 两轮")}
          </h2>
          <p>
            {t(
              "Only the two fixed examples run here. Two read-only calls check six claims and permissions on 24 encrypted fields at one block. No wallet or decryption.",
              "只复核固定样例 A、B。同一区块的两次只读模拟检查六次领取和 24 个加密字段的权限。无需钱包，不解密金额。",
            )}
          </p>
        </div>
        {busy ? (
          <button className="pair-action" onClick={cancel}>
            <RefreshCw className="spin" />
            {t("Cancel", "停止复核")}
            <X />
          </button>
        ) : (
          <button className="pair-action" onClick={compare}>
            <Fingerprint />
            {t("Check both rounds", "复核两轮")}
          </button>
        )}
        {failed && (
          <p className="pair-line" role="alert">
            {t(
              "Could not verify both calls at the same block. Retry or inspect the saved access and gas report below.",
              "未能在同一区块确认两轮，请重试或查看下方已保存的权限与 Gas 报告。",
            )}
          </p>
        )}
        {report && (
          <div className="pair-line" role="status">
            <b className={previous ? "older-report" : ""}>
              <Check />
              {previous
                ? t("Last successful check", "上次成功复核")
                : t("Both passed", "两轮通过")}{" "}
              · 24 / 24 · {report.elapsedSeconds}s
            </b>
            <a
              href={"https://testnet.bscscan.com/block/" + report.block}
              target="_blank"
              rel="noreferrer"
            >
              #{report.block}
              <ArrowUpRight />
            </a>
            <span>
              A {short(report.inputs[0])}　B {short(report.inputs[1])}
            </span>
            <a
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(JSON.stringify(report, null, 2))
              }
              download={"BlindLaunch-pair-" + report.block + ".json"}
            >
              <Download />
              {t("Report", "复核摘要")}
            </a>
          </div>
        )}
        <button className="inspect-trace" onClick={showTrace}>
          {t("Inspect access and gas", "查看权限与 Gas 报告")}
          <ChevronRight />
        </button>
      </section>
    </div>
  );
}
