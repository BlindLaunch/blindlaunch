import { useState } from "react";
import { ChevronDown, Coins, RotateCcw, GripVertical } from "lucide-react";
import { allocate, supply, type Bids } from "./allocation.mts";
import { sealedBounds } from "./fillRange.mts";
import { fmt } from "./model";

type Translate = (en: string, zh: string) => string;

// Keep malformed values invalid rather than quietly dropping a decimal,
// a sign or other characters. Support pasting "1,800" from the invitation.
function parseQuantity(text: string) {
  const value = text.trim();
  return /^[1-9][,，][0-9]{3}$/.test(value)
    ? value.slice(0, 1) + value.slice(2)
    : value;
}

type OrderProps = {
  input: string;
  edit: (next: string) => void;
  valid: boolean;
  projected?: number;
  togglePublic: () => void;
  submit: () => void;
  t: Translate;
};

export function LocalOrder({
  input,
  edit,
  valid,
  projected,
  togglePublic,
  submit,
  t,
}: OrderProps) {
  const bid = Number(input);
  const range = valid ? sealedBounds(bid) : null;
  const locked = projected === undefined;
  const value = valid ? bid : 1;
  return (
    <div className="form local-order">
      <div className={"amount" + (valid ? "" : " invalid")}>
        <input
          id="amount"
          value={input}
          inputMode="numeric"
          placeholder="0"
          autoComplete="off"
          aria-labelledby="bid-heading"
          aria-describedby="order-cost"
          aria-invalid={!valid}
          onChange={(event) => edit(parseQuantity(event.target.value))}
          onKeyDown={(event) => {
            if (!valid || event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && !event.repeat) {
              event.preventDefault();
              submit();
              return;
            }
            if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
            event.preventDefault();
            const step = event.shiftKey ? 100 : 1;
            edit(
              String(
                Math.min(
                  supply,
                  Math.max(1, bid + (event.key === "ArrowUp" ? step : -step)),
                ),
              ),
            );
          }}
        />
        <label htmlFor="amount">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="16" r="15" fill="#85f8ce" />
            <path
              fill="#103b34"
              d="M16 3.5 19 13 28.5 16 19 19 16 28.5 13 19 3.5 16 13 13Z"
            />
            <path
              fill="#245c50"
              d="M7 7 15 11 11 15ZM25 25 17 21 21 17ZM25 7 21 15 17 11ZM7 25 11 17 15 21Z"
            />
          </svg>
          NOVA
        </label>
      </div>
      <input
        className="quantity-rail"
        type="range"
        min={1}
        max={supply}
        value={value}
        aria-label={t("Adjust NOVA quantity", "调整认购数量")}
        aria-valuetext={
          valid
            ? fmt(bid) + " NOVA"
            : t("Enter a valid quantity", "请输入有效数量")
        }
        style={{
          backgroundSize:
            ((value - 1) * 100) / (supply - 1) + "% 4px, 100% 4px",
        }}
        onChange={(event) => edit(event.target.value)}
      />
      <div className="quick">
        {[600, 900, 1800, supply].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={valid && bid === n}
            className={valid && bid === n ? "picked" : ""}
            onClick={() => edit(String(n))}
          >
            {fmt(n)}
          </button>
        ))}
      </div>
      <div className="order-cost between" id="order-cost">
        {range ? (
          <>
            <span>{t("Cost before refunds", "认购所需积分")}</span>
            <b>
              {fmt(bid)} {t("credits", "积分")}
            </b>
          </>
        ) : (
          <span role="alert">
            {t(
              "Enter a whole number from 1 to 3,000.",
              "请输入 1 至 3,000 的整数。",
            )}
          </span>
        )}
      </div>
      {range && (
        <details className="order-range" id="allocation-preview">
          <summary>
            <span>
              {locked
                ? t("Possible allocation", "预计分配范围")
                : t("Public estimate", "公开订单试算")}{" "}
              <ChevronDown />
            </span>
            <output htmlFor="amount">
              {locked
                ? range.low === range.high
                  ? fmt(range.low)
                  : fmt(range.low) + " – " + fmt(range.high)
                : fmt(projected)}{" "}
              NOVA
            </output>
          </summary>
          <p>
            {locked
              ? t(
                  "Each bidder gets the first 1,000 units they ask for. With two other orders of at least one unit each, you can get at most 2,998. This range uses only your request and the rules.",
                  "3,000 份由三人认购，每人申请的前 1,000 份都能满足。其他两人至少各认购 1 份，你最多能分到 2,998 份。范围仅根据规则和你的申请计算。",
                )
              : t(
                  "With both sample orders visible, you can calculate your exact allocation before joining. Switch back to sealed orders to see what the rules alone reveal.",
                  "前两笔样例订单公开后，你能在提交前算出本轮分配结果。切回私密认购就能对照仅凭规则可以知道什么。",
                )}
          </p>
        </details>
      )}
      {range && (
        <button
          type="button"
          className="switch-preview"
          aria-pressed={!locked}
          aria-controls="allocation-preview demo-book"
          onClick={togglePublic}
        >
          {locked
            ? t("What if orders were public?", "如果订单公开呢？")
            : t("Return to sealed orders", "返回私密认购")}
        </button>
      )}
    </div>
  );
}

export function DemoBalance({ t }: { t: Translate }) {
  return (
    <span className="demo-balance">
      <Coins />
      {t("3,000 credits", "可用 3,000 积分")}
    </span>
  );
}

// Post-settlement local example only. Keep the original receipt immutable.
// With the two other requests fixed, our maximum fill is the fill at supply.
export function BidReplay({ bids, t }: { bids: Bids; t: Translate }) {
  const [a, b, original] = bids;
  const [ask, setAsk] = useState(original);
  const { allocation, refund } = allocate([a, b, ask]).orders[2];
  const cap = allocate([a, b, supply]).orders[2].allocation;
  const difference = allocation - Math.min(original, cap);
  const max = Math.max(cap, supply - cap);
  const x = (n: number) => (100 * (n - 1)) / (supply - 1);
  const y = (n: number) => 100 - (n * 90) / max;
  const at = x(ask);
  const bend = x(cap);
  const curve = "M0," + y(1) + " L" + bend + "," + y(cap) + " H100";
  const numbers = [
    [t("Request", "试算认购"), ask],
    [t("NOVA received", "分得 NOVA"), allocation],
    [t("Credits back", "退回积分"), refund],
  ] as const;
  return (
    <section className="bid-replay" aria-labelledby="replay-title">
      <div className="replay-heading">
        <h2 id="replay-title">
          {t("What if you changed your bid?", "换个认购量，结果会变吗？")}
        </h2>
        <button
          type="button"
          onClick={() => setAsk(original)}
          disabled={ask === original}
        >
          <RotateCcw />
          {t("Reset", "还原")}
        </button>
      </div>
      <div className="replay-values">
        {numbers.map(([label, value], i) => (
          <div key={i}>
            <span>{label}</span>
            <b>{fmt(value)}</b>
          </div>
        ))}
      </div>
      <div className="replay-plot">
        <div className="replay-art" aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <defs>
              <linearGradient id="fill-fade" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#49f8c4" stopOpacity=".24" />
                <stop offset="1" stopColor="#49f8c4" stopOpacity=".02" />
              </linearGradient>
            </defs>
            <path d={curve + " V100 H0 Z"} fill="url(#fill-fade)" />
            <path
              d={curve}
              fill="none"
              stroke="#7ef9ce"
              strokeWidth="2.4"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={"M0,100 H" + bend + " L100," + y(supply - cap)}
              stroke="#b5a3ff"
              fill="none"
              strokeWidth="2"
              strokeDasharray="5 3"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <i className="replay-limit" style={{ left: bend + "%" }} />
          <i className="replay-marker" style={{ left: at + "%" }}>
            <i style={{ top: y(allocation) + "%" }} />
            <i style={{ top: y(refund) + "%" }} />
            <GripVertical />
          </i>
        </div>
        <input
          type="range"
          min={1}
          max={supply}
          value={ask}
          aria-label={t("Try a different request", "拖动试算其他认购数量")}
          aria-describedby="replay-note"
          aria-valuetext={numbers
            .map(([label, value]) => label + " " + fmt(value))
            .join(", ")}
          onChange={(event) => setAsk(Number(event.target.value))}
        />
      </div>
      <div className="replay-foot">
        <span>1</span>
        <button
          type="button"
          onClick={() => setAsk(cap)}
          aria-pressed={ask === cap}
        >
          {t("Try the cap", "试算分配上限")} · {fmt(cap)}
        </button>
        <span>{fmt(supply)}</span>
      </div>
      <p id="replay-note">
        {ask === original
          ? t(
              `Drag to change your bid. Above ${fmt(cap)}, only your refund grows.`,
              `拖动图表试算。超过 ${fmt(cap)} 份后，增加的积分会全部退回。`,
            )
          : difference === 0
            ? t(
                "Same allocation as your receipt. Only the refund changes.",
                "获配数量与原回执相同，只有退回积分发生变化。",
              )
            : difference > 0
              ? t(
                  `You would get ${fmt(difference)} more NOVA. Your receipt stays unchanged.`,
                  `比原回执多分得 ${fmt(difference)} 份 NOVA。试算不影响原回执。`,
                )
              : t(
                  `You would get ${fmt(-difference)} fewer NOVA. Your receipt stays unchanged.`,
                  `比原回执少分得 ${fmt(-difference)} 份 NOVA。试算不影响原回执。`,
                )}
      </p>
    </section>
  );
}
