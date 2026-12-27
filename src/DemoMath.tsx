import { allocate, supply, type Bids } from "./allocation.mts";
import { fmt } from "./model";
type Translate = (en: string, zh: string) => string;

export function SplitReason({
  result,
  t,
}: {
  result: ReturnType<typeof allocate>;
  t: Translate;
}) {
  const { unissued, participants, cap, remaining } = result;
  return (
    <>
      {participants === 0
        ? t(
            "All bids fit. Each seat gets its full request.",
            "总需求未超出供应，三笔认购均全额满足。",
          )
        : participants === 3
          ? t(
              "All three bids exceed the equal share of 1,000. Each seat gets 1,000 NOVA.",
              "三笔认购都超过均分额度，每人分得 1,000 NOVA。",
            )
          : participants === 1
            ? t(
                `The two smaller bids are filled. The largest order gets the remaining ${fmt(cap)} NOVA.`,
                `两笔较小认购已满足，剩余 ${fmt(cap)} 份分给最大一笔认购。`,
              )
            : t(
                `The smallest bid takes ${fmt(supply - remaining)} NOVA. The other two split the remaining ${fmt(remaining)}, getting ${fmt(cap)} each.`,
                `先给认购最少的人 ${fmt(supply - remaining)} 份，剩下 ${fmt(remaining)} 份由另外两人均分，每人 ${fmt(cap)} 份。`,
              )}
      {participants > 0 &&
        unissued > 0 &&
        t(
          " One unit stays unissued to keep the split equal.",
          "为保持均分，余下 1 份不发行。",
        )}
    </>
  );
}

export function DemoMath({ bids, t }: { bids: Bids; t: Translate }) {
  const result = allocate(bids);
  const { orders, unissued } = result;
  const names = [t("Seat 1", "第一席"), t("Seat 2", "第二席"), t("You", "你")];
  return (
    <div className="demo-math">
      <div className="supply-bar" aria-hidden="true">
        {orders.map((order, i) => (
          <i
            key={i}
            style={{ width: (100 * order.allocation) / supply + "%" }}
          />
        ))}
      </div>
      <table>
        <caption>
          {t("Local sample · 3,000 NOVA", "本地样例 · 共 3,000 NOVA")}
        </caption>
        <thead>
          <tr>
            <th scope="col">{t("Seat", "席位")}</th>
            <th scope="col">{t("Bid", "认购")}</th>
            <th scope="col">{t("Fill", "分配")}</th>
            <th scope="col">{t("Refund", "退款")}</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order, i) => (
            <tr key={i}>
              <th scope="row">
                <i />
                {names[i]}
              </th>
              <td>{fmt(order.bid)}</td>
              <td>{fmt(order.allocation)}</td>
              <td>{fmt(order.refund)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="demo-sum">
        <span>
          {t("Total issued", "已分配")} <b>{fmt(result.total)}</b>
        </span>
        <span>
          {t("Unissued", "未发行")} <b>{fmt(unissued)}</b>
        </span>
      </div>
      <p>
        <SplitReason result={result} t={t} />
      </p>
    </div>
  );
}
