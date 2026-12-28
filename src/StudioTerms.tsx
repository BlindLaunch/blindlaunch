import { useState } from "react";
import { RotateCcw, SlidersHorizontal, ArrowRightLeft } from "lucide-react";
import { fmt } from "./model";
import { example, preview, valid, type Terms } from "./studio.mts";
type T = (en: string, zh: string) => string;
export function TermsForm({
  t,
  value,
  change,
  locked,
}: {
  t: T;
  value: Terms;
  change: (x: Terms) => void;
  locked: boolean;
}) {
  const set = (patch: Partial<Terms>) => change({ ...value, ...patch });
  return (
    <fieldset disabled={locked} className="st-fields">
      <legend>
        <SlidersHorizontal />
        {t("Sale terms", "发行参数")}
      </legend>
      <div className="st-split">
        <label>
          {t("Token symbol", "代币简称")}
          <input
            value={value.ticker}
            maxLength={8}
            autoComplete="off"
            onChange={(e) => set({ ticker: e.target.value.toUpperCase() })}
          />
        </label>
        <label>
          {t("Supply", "发行总量")}
          <input
            value={value.supply || ""}
            type="number"
            min={value.seats}
            max={100000}
            step={1}
            onChange={(e) => set({ supply: Number(e.target.value) })}
          />
        </label>
        <label>
          {t("Price per token", "每枚单价")}
          <div className="st-unit">
            <input
              aria-label={t("Unit price", "单价")}
              type="number"
              min={1}
              max={100}
              value={value.price || ""}
              onChange={(e) => set({ price: Number(e.target.value) })}
            />
            <span>tUSD</span>
          </div>
        </label>
        <label>
          {t("Order window", "认购时长")}
          <select
            value={value.minutes}
            onChange={(e) => set({ minutes: Number(e.target.value) })}
          >
            {[5, 10, 30, 60, 240, 1440].map((n) => (
              <option key={n} value={n}>
                {n < 60 ? n + t(" min", " 分钟") : n / 60 + t(" hr", " 小时")}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div
        className="st-seats"
        role="group"
        aria-label={t("Wallet limit", "钱包上限")}
      >
        <span>{t("Wallet limit", "钱包上限")}</span>
        <div>
          {[2, 3, 4, 5, 6, 7, 8].map((n) => (
            <button
              type="button"
              key={n}
              aria-pressed={value.seats === n}
              onClick={() => set({ seats: n })}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      {!valid(value) && (
        <p role="alert">
          {t(
            "Use 2–8 uppercase letters or digits starting with a letter, excluding TUSD. Supply must cover all seats, up to 100,000. Price must be 1–100. Use whole numbers.",
            "简称为 2–8 位大写字母或数字，字母开头，保留 TUSD。总量须在席位数和 100,000 之间，单价 1–100，均为整数。",
          )}
        </p>
      )}
    </fieldset>
  );
}
export function Preview({ t, terms }: { t: T; terms: Terms }) {
  const { supply, price, seats, ticker } = terms;
  const [amounts, setAmounts] = useState<(string | undefined)[]>([]);
  if (!valid(terms))
    return (
      <div id="preview" className="st-panel">
        <h2>{t("Preview paused", "预览已暂停")}</h2>
        <p>
          {t("Check the highlighted terms to resume.", "请先检查发行参数。")}
        </p>
      </div>
    );
  const vals = Array.from(
    { length: seats },
    (_, i) =>
      amounts[i] ??
      String(Math.max(1, Math.round((supply * example[i]) / 8000))),
  );
  const validOrders = vals.every(
    (v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= supply,
  );
  const result = validOrders ? preview(terms, vals.map(Number)) : null;
  const scale = Math.max(...(result ? vals.map(Number) : [1]));
  return (
    <section id="preview" className="st-panel st-sandbox">
      <div className="st-flex">
        <div className="st-tag">
          <span className="dot" />
          {t("LOCAL PREVIEW", "本地试算")}
        </div>
        <button className="st-text" onClick={() => setAmounts([])}>
          <RotateCcw />
          {t("Reset orders", "重置订单")}
        </button>
      </div>
      <h2>
        {t("How would ", "这 ")}
        {fmt(supply)} {ticker}
        {t(" be split?", " 怎么分？")}
      </h2>
      <p>
        {t(
          "Edit a sample order to see what each wallet gets. Public examples only.",
          "修改下方任一笔样例，查看每个钱包能拿到多少、退回多少。",
        )}
      </p>
      <div className="st-ledger">
        <div className="st-tr st-label">
          <span>#</span>
          <span>{t("Order", "认购量")}</span>
          <span>{t("Tokens received", "实际到账")}</span>
          <span>{t("Refund", "退回")} · tUSD</span>
        </div>
        {vals.map((v, i) => {
          const row = result?.rows[i];
          return (
            <div className="st-tr" key={i}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              <input
                autoComplete="off"
                aria-label={t("Sample order ", "模拟认购 ") + (i + 1)}
                inputMode="numeric"
                maxLength={6}
                value={v}
                onChange={(e) => {
                  const copy = amounts.slice();
                  copy[i] = e.target.value;
                  setAmounts(copy);
                }}
              />
              <div className="st-visual">
                {row && (
                  <span className="st-stack">
                    <i
                      style={{ width: (row.allocation / scale) * 100 + "%" }}
                    />
                    <i
                      style={{
                        width:
                          ((row.quantity - row.allocation) / scale) * 100 + "%",
                      }}
                    />
                  </span>
                )}
                <b>{row ? fmt(row.allocation) : "—"}</b>
              </div>
              <b>{row ? fmt(row.refund) : "—"}</b>
            </div>
          );
        })}
      </div>
      {result ? (
        <>
          <div className="st-totals" aria-live="polite">
            <div>
              {t("Allocated", "分配总量")}
              <b>{fmt(result.issued)}</b>
            </div>
            <div>
              {t("Issuer · tUSD", "项目方收到 · tUSD")}
              <b>{fmt(result.revenue)}</b>
            </div>
            <div>
              {t("Refunds · tUSD", "总退款 · tUSD")}
              <b>{fmt(result.refunds)}</b>
            </div>
          </div>
          <p className="st-explain">
            <ArrowRightLeft />
            <span>
              {result.orders > supply
                ? t(
                    "With " +
                      fmt(result.orders) +
                      " ordered, each wallet receives up to " +
                      fmt(result.cap) +
                      " tokens.",
                    "共认购 " +
                      fmt(result.orders) +
                      " 枚，每个钱包最多分到 " +
                      fmt(result.cap) +
                      " 枚。",
                  )
                : t(
                    "Supply covers every order.",
                    "供应充足，所有订单全额满足。",
                  )}{" "}
              {t(
                "Each unfilled token returns " + price + " tUSD.",
                "每少分一枚退回 " + price + " tUSD。",
              )}{" "}
              {supply > result.issued &&
                t(
                  fmt(supply - result.issued) + " remain unissued.",
                  fmt(supply - result.issued) + " 枚未发行。",
                )}
            </span>
          </p>
        </>
      ) : (
        <p role="alert">
          {t(
            "Enter whole sample orders between 1 and ",
            "样例请输入整数，范围 1 至 ",
          )}
          {fmt(supply)}.
        </p>
      )}
      <small>
        {t(
          "Plaintext calculation. These sample orders never enter a deployed sale.",
          "样例仅在本地明文试算，不会带入测试网活动。",
        )}
      </small>
    </section>
  );
}
