import { useState, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  Check,
  Eye,
  EyeOff,
  LockKeyhole,
  RefreshCw,
  Download,
  Fingerprint,
  X,
} from "lucide-react";
import { allocate, comparison, examples } from "./allocation.mts";
import { fmt, short } from "./model";
import type { runComparison } from "./paired.mts";
import "./evidence.css";
type Report = Awaited<ReturnType<typeof runComparison>>;
type Translate = (en: string, zh: string) => string;
const books = [examples[0], comparison].map(allocate);

export default function Comparison({
  t,
  visible,
}: {
  t: Translate;
  visible: boolean;
}) {
  const [revealed, show] = useState(false);
  const [report, save] = useState<Report>();
  const [busy, working] = useState(false);
  const [failed, fail] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  async function compare() {
    if (job.current) return;
    const control = new AbortController();
    job.current = control;
    working(true);
    fail(false);
    save(undefined);
    try {
      const { runComparison } = await import("./paired.mts");
      control.signal.throwIfAborted();
      const result = await runComparison(control.signal);
      if (!control.signal.aborted) save(result);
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
  return (
    <div className="comparison">
      <section className="pair-intro">
        <div>
          <div className="kicker">
            <span className="dot" /> {t("PRIVACY EXPERIMENT", "隐私对照实验")}{" "}
            <span className="rule" /> A / B
          </div>
          <h1>
            {t("Can you predict your fill?", "你能提前算出自己的份额吗？")}
          </h1>
          <p>
            {t(
              "You bid 1,800 in both rounds. Even knowing total demand is 4,800, you still need the other two bids to predict your share.",
              "两轮你都认购 1,800 份。即使知道总需求都是 4,800 份，还要知道另外两笔订单如何分布，才能算出自己的份额。",
            )}
          </p>
        </div>
        <button
          className="primary"
          aria-pressed={revealed}
          onClick={() => show(!revealed)}
        >
          {revealed ? <EyeOff /> : <Eye />}
          {revealed
            ? t("Hide examples", "隐藏示例金额")
            : t("Reveal examples", "揭晓两轮示例")}
        </button>
      </section>
      <div className="grid pair-books" aria-live="polite">
        {books.map((book, i) => (
          <section key={i} className="panel">
            <div className="title">
              <h2>
                <em>{i ? "B" : "A"}</em>
                {t("Round ", "轮次 ")}0{i + 1}
              </h2>
              <span className="counter">
                {t("3 bids", "3 笔认购")} · 3,000 NOVA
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
          </section>
        ))}
      </div>
      <section className="explanation">
        <b>
          {revealed
            ? t("A difference of 200 NOVA", "相差 200 份 NOVA")
            : t("What does a late bidder learn?", "最后入场的人能看到什么？")}
        </b>
        <p>
          {revealed
            ? t(
                "A fills the 600-unit order first. The two larger orders split 2,400. In B, all three bids exceed 1,000, so everyone gets 1,000. A public book lets the last bidder choose whether to enter using this information.",
                "A 轮先满足 600 份小单，另外两席平分 2,400 份。B 轮三笔需求都超过 1,000 份，每人均分 1,000。若订单公开，最后入场的人就能据此决定是否参与。",
              )
            : t(
                "A public book lets the final bidder calculate the outcome before committing. BlindLaunch shows occupied seats and timing while the contract calculates on encrypted amounts.",
                "订单公开时，最后一位可以先算结果，再决定是否入场。BlindLaunch 公开席位和时间，合约在密文上计算分配。",
              )}
        </p>
        <small>
          {t(
            "These examples use local arithmetic. The total is a teaching aid. The contract never publishes it. A receipt can still reveal ranges.",
            "金额由本地样例计算。总需求仅供讲解，合约不会公布。个人回执仍可能让人推断其他订单的范围。",
          )}
        </small>
      </section>
      <section className="pair-run panel">
        <div>
          <h2>
            {t("Replay both rounds on BSC Testnet", "在 BSC 测试网复核两轮")}
          </h2>
          <p>
            {t(
              "One block, two independent calls. Check six claims and permissions on 24 encrypted fields without a wallet. No amounts are decrypted.",
              "在同一区块独立模拟两轮，检查六次领取和 24 个加密字段的权限。无需钱包，不解密金额。",
            )}
          </p>
        </div>
        {busy ? (
          <button
            className="pair-action"
            onClick={() => {
              job.current?.abort();
              job.current = null;
              working(false);
            }}
          >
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
              "Both calls must pass at the same block. Check the connection and retry.",
              "未能在同一区块确认两轮，请检查网络并重试。",
            )}
          </p>
        )}
        {report && (
          <div className="pair-line" role="status">
            <b>
              <Check />
              {t("Both passed", "两轮通过")} · 24 / 24 · {report.elapsedSeconds}
              s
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
      </section>
    </div>
  );
}
