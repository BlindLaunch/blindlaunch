import { useMemo, useId, useRef } from "react";
import {
  Check,
  ArrowRight,
  SlidersHorizontal,
  Minus,
  Plus,
} from "lucide-react";
import { enumerateFills, lastBid, pair, splitAt } from "./fillRange.mts";
import { fmt } from "./model";
import type { Bids } from "./allocation.mts";

type Props = {
  t: (en: string, zh: string) => string;
  first: number;
  setFirst: (n: number) => void;
  target: number;
  simulate: (bids: Bids) => void;
};

export function TargetResult({ delta, t }: { delta: number; t: Props["t"] }) {
  return (
    <span className={delta >= 0 ? "met" : "miss"}>
      {delta >= 0 ? <Check /> : null}
      {delta === 0
        ? t("Exact target", "刚好达标")
        : delta > 0
          ? t(fmt(delta) + " above target", "超过目标 " + fmt(delta))
          : t(fmt(-delta) + " short", "还差 " + fmt(-delta))}
    </span>
  );
}

export default function FillChart({
  t,
  first,
  setFirst,
  target,
  simulate,
}: Props) {
  const stats = useMemo(enumerateFills, []);
  const { fills, min, max, distinct } = stats;
  const count = fills.length;
  const bids = splitAt(first);
  const fill = fills[first - 1];
  const met = stats.meeting(target);
  // On the descending side pick the final exact match before the next
  // step misses. At the minimum the flat center always qualifies.
  const boundary = fills.findIndex((n) => n < target);
  const exact = boundary > 0 ? boundary : fills.indexOf(target) + 1;
  const fade = useId();
  const field = useId();
  const slider = useRef<HTMLInputElement>(null);
  // One horizontal segment per integer input. The two sides are symmetric
  // because swapping the first two seats cannot change the last allocation.
  const line = useMemo(() => {
    let d = "M0 " + fills[0];
    for (let i = 1; i < fills.length; i++) {
      if (fills[i] !== fills[i - 1]) d += "H" + (i - 0.5) + "V" + fills[i];
    }
    return d + "H" + (fills.length - 1);
  }, [fills]);
  const y = (v: number) => (100 * (max - v)) / (max - min) + "%";
  const x = (100 * (first - 1)) / (count - 1) + "%";
  function moveMarker(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left) / rect.width),
    );
    setFirst(1 + Math.round(fraction * (count - 1)));
  }
  return (
    <section className="panel split-lab">
      <div className="split-head">
        <div>
          <div className="kicker">
            <SlidersHorizontal />
            {t("LOCAL EXPERIMENT", "本地试算")}
          </div>
          <h2>
            {t(
              "One total, " + fmt(distinct) + " possible fills",
              "相同总需求，" + fmt(distinct) + " 种分配结果",
            )}
          </h2>
          <p>
            {t(
              "Drag the marker to split 3,000 credits between the first two seats. Your bid stays at 1,800.",
              "拖动标记，调整前两席各自的认购额。两席合计固定为 3,000 积分，你始终认购 1,800 份。",
            )}
          </p>
        </div>
        <div
          className="split-jump"
          role="group"
          aria-label={t("Load a split", "载入示例")}
        >
          {exact > 0 && (
            <button className="match-target" onClick={() => setFirst(exact)}>
              {t("Hit target", "跳到目标")}
            </button>
          )}
          {pair.map(([n], i) => (
            <button
              key={n}
              aria-pressed={first === n}
              onClick={() => setFirst(n)}
            >
              {t("Load ", "载入 ")}
              {i ? "B" : "A"}
            </button>
          ))}
        </div>
      </div>
      <div className="plot-body">
        <div>
          <div className="axis-name">
            {t("Your allocation · NOVA", "你的份额 · NOVA")}
            <TargetResult delta={fill - target} t={t} />
          </div>
          <div
            className="fill-plot"
            style={{ touchAction: "pan-y" }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              slider.current?.focus({ preventScroll: true });
              moveMarker(e);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              moveMarker(e);
            }}
          >
            <svg
              aria-hidden="true"
              viewBox={"0 0 " + (count - 1) + " " + (max - min)}
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id={fade} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor="#63ebc3" stopOpacity=".04" />
                  <stop offset="1" stopColor="#63ebc3" stopOpacity=".35" />
                </linearGradient>
              </defs>
              <g transform={"translate(0 " + max + ") scale(1 -1)"}>
                <path
                  d={line + "V" + min + "H0Z"}
                  fill={"url(#" + fade + ")"}
                  stroke="none"
                />
                <path
                  d={line}
                  fill="none"
                  stroke="#7dfad0"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            </svg>
            <span className="y-mark" style={{ top: y(max) }}>
              {fmt(max)}
            </span>
            <span className="y-mark" style={{ top: y(min) }}>
              {fmt(min)}
            </span>
            <div className="plot-goal" style={{ top: y(target) }}>
              <span
                style={
                  first > count / 2 ? { left: 0, right: "auto" } : undefined
                }
              >
                {t("Target ", "目标 ")}
                {fmt(target)}
              </span>
            </div>
            <div aria-hidden="true" className="plot-cursor" style={{ left: x }}>
              <i style={{ top: y(fill) }} />
            </div>
            <input
              ref={slider}
              type="range"
              id={field}
              min={1}
              max={count}
              step={1}
              value={first}
              onChange={(e) => setFirst(Number(e.currentTarget.value))}
              aria-valuetext={t(
                "Seat 1 " +
                  fmt(first) +
                  ", seat 2 " +
                  fmt(bids[1]) +
                  ", your fill " +
                  fmt(fill),
                "第一席 " +
                  fmt(first) +
                  "，第二席 " +
                  fmt(bids[1]) +
                  "，你分得 " +
                  fmt(fill),
              )}
            />
          </div>
          <div className="axis-line">
            <span>1</span>
            <div className="plot-nudge">
              <button
                aria-label={t("Decrease first bid", "第一席减少 1 积分")}
                disabled={first === 1}
                onClick={() => setFirst(first - 1)}
              >
                <Minus />
              </button>
              <label htmlFor={field}>{t("Seat 1 bid", "第一席认购额")}</label>
              <button
                aria-label={t("Increase first bid", "第一席增加 1 积分")}
                disabled={first === count}
                onClick={() => setFirst(first + 1)}
              >
                <Plus />
              </button>
            </div>
            <span>{fmt(count)}</span>
          </div>
        </div>
        <div className="plot-readout">
          <div className="split-inputs">
            <span>
              {t("Seat 1", "第一席")}
              <b>{fmt(first)}</b>
            </span>
            <span>
              {t("Seat 2", "第二席")}
              <b>{fmt(bids[1])}</b>
            </span>
            <span>
              {t("Your bid", "你的认购")}
              <b>{fmt(lastBid)}</b>
            </span>
          </div>
          <div className="split-output" aria-live="polite" aria-atomic="true">
            <span>
              {t("Your fill", "你的份额")}
              <strong>
                {fmt(fill)} <em>NOVA</em>
              </strong>
            </span>
            <span>
              {t("Refund", "退回积分")}
              <strong>{fmt(lastBid - fill)}</strong>
            </span>
          </div>
          <button className="pair-action" onClick={() => simulate(bids)}>
            {t("Try this split in demo", "在本地演示中试用这组订单")}
            <ArrowRight />
          </button>
        </div>
      </div>
      <div className="split-context">
        <b>
          {fmt(met)} / {fmt(count)}
        </b>
        <span>
          {t(
            "ordered splits meet your " +
              fmt(target) +
              " NOVA target. Both earlier bids must be positive whole numbers. This count does not predict how people will bid.",
            "组有序拆分达到 " +
              fmt(target) +
              " NOVA 的目标。前两笔均取正整数，交换席位分别计数。此结果不代表实际达标概率。",
          )}
        </span>
      </div>
    </section>
  );
}
