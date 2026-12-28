import { useRef, useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  Check,
  Eye,
  RotateCcw,
  LockKeyhole,
  RefreshCw,
  Download,
  Fingerprint,
  X,
} from "lucide-react";
import { allocate, type Bids } from "./allocation.mts";
import { lastBid, pair, targets } from "./fillRange.mts";
import FillChart, { TargetResult } from "./FillChart";
import { fmt } from "./model";
import {
  matchingSteps,
  reviewFailure,
  ReviewStatus,
  type Review,
} from "./Review";
import "./evidence.css";
import "./comparison.css";
type Translate = (en: string, zh: string) => string;
const books = pair.map(allocate);
const rounds = ["A", "B"] as const;
type Choice = 0 | 1 | "both" | null;

export default function Comparison({
  t,
  visible,
  simulate,
  showTrace,
  review,
}: {
  t: Translate;
  visible: boolean;
  review: Review;
  simulate: (bids: Bids) => void;
  showTrace: () => void;
}) {
  const [choice, setChoice] = useState<Choice>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const revealed = choice !== null;
  const selected = typeof choice === "number" ? choice : null;
  const [target, pick] = useState<number>(1100);
  const [first, setFirst] = useState(pair[0][0]);
  const {
    reports,
    progress: busy,
    failed,
    previous,
    cancel,
    run: compare,
  } = review;
  const report = review.reference ? undefined : reports?.pair;
  if (!visible) return null;
  const [a, b] = books.map((book) => book.orders[2].allocation);
  const finding =
    target <= b
      ? t("Both rounds meet your target", "两轮都达标")
      : target <= a
        ? t("Only A meets your target", "只有 A 轮达标")
        : t("Neither round meets your target", "两轮都未达标");
  const chosen = selected === null ? null : books[selected].orders[2];
  const difference = chosen ? chosen.allocation - target : 0;
  function decide(next: Choice) {
    setChoice(next);
    setFirst(pair[next === 1 ? 1 : 0][0]);
    requestAnimationFrame(() =>
      heading.current?.focus({ preventScroll: true }),
    );
  }
  function inspect() {
    // A visit to an active check or a saved reference must never start another run.
    if (!busy && !review.reference && !report) void compare();
    showTrace();
  }
  const checkLabel = busy
    ? t("Follow the check", "查看复核进度")
    : review.reference
      ? t("Review saved report", "查看待复核报告")
      : report
        ? t("View testnet report", "查看测试网报告")
        : t("Check both rounds", "核验两轮结果");
  const insight =
    target <= b
      ? t(
          "Both rounds meet this minimum. Try 1,100 NOVA to see when knowing earlier bids would affect your choice.",
          "两轮都能达到这个目标。试试 1,100 份，看看提前知道认购金额会怎样影响选择。",
        )
      : target > a
        ? t(
            "Neither example reaches this minimum. Try 1,100 NOVA to see when one round qualifies.",
            "这两轮都达不到目标。试试 1,100 份，看看哪轮能达标。",
          )
        : t(
            "Only A meets your target. With public bids, the last bidder could see this before committing. Earlier bidders couldn’t.",
            "如果认购金额公开，你就能在入场前算出只有 A 轮达标。先入场的人没有这个选择。",
          );
  return (
    <div className="comparison">
      <section className="pair-intro decision">
        <div className="decision-info">
          <div className="kicker">
            <span className="dot" />
            {revealed
              ? t("LOCAL RESULT", "本地试算结果")
              : t("COMMUNITY SALE", "社区代币发行")}
            <span className="rule" />
            {selected === null
              ? t("A / B · No wallet", "A / B · 无需钱包")
              : t("YOU PICKED ", "你选择了 ") + rounds[selected]}
          </div>
          <h1 tabIndex={-1} ref={heading} aria-live="polite">
            {!revealed ? (
              t(
                `Allocation target of ${fmt(target)} NOVA`,
                `认购目标为至少 ${fmt(target)} 份 NOVA`,
              )
            ) : chosen && selected !== null ? (
              <>
                {t(
                  `Round ${rounds[selected]} fills ${fmt(chosen.allocation)} NOVA`,
                  `${rounds[selected]} 轮分得 ${fmt(chosen.allocation)} 份`,
                )}
                <TargetResult delta={difference} t={t} />
              </>
            ) : (
              finding
            )}
          </h1>
          <p>
            {revealed
              ? insight
              : t(
                  "You’re the last buyer in a fixed-price sale. You request 1,800 NOVA. Both rounds offer 3,000 against orders for 4,800. Pick a round before seeing the other orders.",
                  "你是最后一位认购者，申请 1,800 份 NOVA。两轮均按固定价格发行 3,000 份，认购总量均为 4,800 份。在其他订单保密时选择一轮，或直接对比分配结果。",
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
        {!revealed ? (
          <div className="pick-options" key="choose">
            <div
              role="group"
              aria-label={t("Choose a sealed round", "选择一轮密封认购")}
            >
              <button className="take-a" onClick={() => decide(0)}>
                {t("Pick A", "选 A 轮")} <ArrowRight />
              </button>
              <button className="take-b" onClick={() => decide(1)}>
                {t("Pick B", "选 B 轮")} <ArrowRight />
              </button>
            </div>
            <button
              className="primary reveal-only"
              onClick={() => decide("both")}
            >
              <Eye />
              {t("Just reveal both", "直接揭晓两轮")}
            </button>
          </div>
        ) : (
          <div className="pick-options" key="result">
            <button
              className="primary check-now"
              disabled={review.opening}
              onClick={(e) => {
                if (e.detail <= 1) inspect();
              }}
            >
              <Fingerprint />
              {checkLabel}
            </button>
            <small>
              {busy
                ? t("Read-only check in progress", "只读复核中")
                : review.reference
                  ? t("Unverified", "待复核") +
                    " · #" +
                    review.reference.target.block
                  : report
                    ? t("Last successful check", "上次成功复核") +
                      " · #" +
                      report.block
                    : t(
                        "BSC Testnet · Read only · No wallet",
                        "BSC 测试网 · 只读 · 无需钱包",
                      )}
            </small>
            <button className="start-over" onClick={() => decide(null)}>
              <RotateCcw />
              {t("Choose again", "重新选择")}
            </button>
          </div>
        )}
      </section>
      <div className="grid pair-books">
        {books.map((book, i) => {
          const delta = book.orders[2].allocation - target;
          return (
            <section
              key={i}
              className={selected === i ? "panel picked-round" : "panel"}
            >
              <div className="title">
                <h2>
                  <em aria-hidden="true">{i ? "B" : "A"}</em>
                  {selected === i
                    ? t("Your pick", "你的选择")
                    : t("Round ", "轮次 ") + "0" + (i + 1)}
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
                <div className="fill-meter" aria-hidden="true">
                  <i
                    style={{
                      width: (book.orders[2].allocation / lastBid) * 100 + "%",
                    }}
                  />
                  <span style={{ left: (target / lastBid) * 100 + "%" }} />
                </div>
              )}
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
      {(busy || failed || report || review.reference) && (
        <section className="pair-run panel">
          <div>
            <h2>
              {t(
                "Replay A and B on BSC Testnet",
                "在 BSC 测试网复核 A、B 两轮",
              )}
            </h2>
            <p>
              {t(
                "Checks access and gas for the two fixed examples. No wallet or decryption.",
                "只读核对两组固定样例的权限和费用。无需钱包，不解密金额。",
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
            <button
              className="pair-action"
              disabled={review.opening}
              onClick={compare}
            >
              <Fingerprint />
              {review.reference
                ? t("Compare at latest block", "在最新区块对照")
                : t("Check both rounds", "复核两轮")}
            </button>
          )}
          {busy && <ReviewStatus progress={busy} t={t} />}
          {failed && (
            <p className="pair-line" role="alert">
              <span>
                {reviewFailure(failed, t)}{" "}
                {report
                  ? t(
                      "Showing the last successful check.",
                      "下方保留上次成功记录。",
                    )
                  : review.reference
                    ? t("The reference remains unverified.", "原报告仍未核验。")
                    : t(
                        "Retry or open the saved example below.",
                        "可重试或查看下方已保存的样例。",
                      )}
              </span>
            </p>
          )}
          {report && (
            <div className="pair-line" role="status">
              <b className={previous ? "older-report" : ""}>
                <Check />
                {previous
                  ? t("Last successful check", "上次成功复核")
                  : t("Both passed", "两轮通过")}{" "}
                · {t("24 fields", "24 个字段")}
              </b>
              <a
                href={"https://testnet.bscscan.com/block/" + report.block}
                target="_blank"
                rel="noreferrer"
              >
                #{report.block}
                <ArrowUpRight />
              </a>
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
            {busy ? (
              t(
                "Follow this check in Access & gas",
                "到「权限与 Gas」查看本次复核进度",
              )
            ) : review.reference ? (
              t("Review saved block #", "复核已保存的区块 #") +
              review.reference.target.block
            ) : reports ? (
              <>
                <span>
                  {t("View permissions and gas", "查看权限与 Gas")} · #
                  {reports.trace.block}
                </span>
                {review.comparison && !previous && (
                  <span>
                    {review.comparison.mode === "original"
                      ? t("Original block", "原区块复跑")
                      : t("Latest block comparison", "最新区块对照")}{" "}
                    · {review.comparison.matched} / 16{" "}
                    {t("match the report", "项与报告相符")}
                  </span>
                )}
                <strong>
                  {matchingSteps(reports.trace.rounds)} / 8{" "}
                  {t("gas readings match", "步 Gas 相同")}
                </strong>
              </>
            ) : (
              t("View saved permissions and gas", "查看已保存的权限与 Gas 样例")
            )}
            <ChevronRight />
          </button>
        </section>
      )}
      {revealed && (
        <FillChart
          t={t}
          first={first}
          setFirst={setFirst}
          target={target}
          simulate={simulate}
        />
      )}
    </div>
  );
}
