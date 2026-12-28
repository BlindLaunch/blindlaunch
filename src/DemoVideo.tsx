import { CirclePlay } from "lucide-react";
import { allocate } from "./allocation.mts";
import { fmt } from "./model";

const film = "https://youtu.be/BvC96zdfZ6E";
// These three amounts were disclosed by the operator in the recording.
// Keep this example independent of the wallet, RPC results and imported logs.
const recording = allocate([600, 2400, 1800]);
const chapters = [106, 118, 131];

export function receiptChapter(seat: number) {
  const seconds = chapters[seat - 1];
  return {
    wallet: "ABC"[seat - 1],
    time:
      Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0"),
    href: film + "?t=" + seconds,
  };
}

export function DemoReceipts({ t }: { t: (en: string, zh: string) => string }) {
  const { orders, demand, total } = recording;
  const refunds = orders.reduce((sum, order) => sum + order.refund, 0);
  return (
    <details className="film-math">
      <summary>
        {t("Recalculate the three demo receipts", "用视频样例复算三张回执")}
      </summary>
      <table>
        <caption>
          {t(
            "Local calculation using the bids disclosed in the video. Each NOVA costs one test credit.",
            "按演示者在视频中公开的认购额在本地计算。每份 NOVA 使用 1 测试积分。",
          )}
        </caption>
        <thead>
          <tr>
            <th scope="col">{t("Video", "视频")}</th>
            <th scope="col">{t("Bid", "认购")}</th>
            <th scope="col">NOVA</th>
            <th scope="col">{t("Refund", "退回")}</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order, index) => {
            const { wallet, time, href } = receiptChapter(index + 1);
            return (
              <tr key={wallet}>
                <th scope="row">
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t(
                      `Watch wallet ${wallet} at ${time}`,
                      `观看钱包 ${wallet} 的回执，${time}`,
                    )}
                  >
                    {wallet} <span>{time}</span>
                  </a>
                </th>
                <td>{fmt(order.bid)}</td>
                <td>{fmt(order.allocation)}</td>
                <td>{fmt(order.refund)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{t("Total", "合计")}</th>
            <td>{fmt(demand)}</td>
            <td>{fmt(total)}</td>
            <td>{fmt(refunds)}</td>
          </tr>
        </tfoot>
      </table>
      <p>
        {t(
          "A gets all 600 requested. B and C each want more than half of the remaining 2,400, so each gets 1,200.",
          "A 申请的 600 份全部满足。B 和 C 的需求都超过剩余 2,400 份的一半，因此各得 1,200 份。",
        )}
      </p>
      <div>
        <a href={location.pathname + "#compare"}>
          {t("Why hide bids?", "为什么要保密？")}
        </a>
        <a
          href="https://github.com/BlindLaunch/blindlaunch/blob/main/contracts/BlindLaunch.sol#L70-L103"
          target="_blank"
          rel="noreferrer"
        >
          {t("Settlement code", "查看结算代码")} ↗
        </a>
      </div>
    </details>
  );
}

export default function DemoVideo({
  receipts = false,
  t,
}: {
  receipts?: boolean;
  t: (en: string, zh: string) => string;
}) {
  return (
    <a
      className="demo-video"
      aria-label={
        receipts ? undefined : t("Watch demo · 3:00", "观看演示 · 3:00")
      }
      href={receipts ? film + "?t=" + chapters[0] : film}
      target="_blank"
      rel="noreferrer"
    >
      <CirclePlay aria-hidden="true" />
      {receipts
        ? t("Watch receipt decryption", "观看回执解密")
        : t("Watch demo", "观看演示")}
      <span>{receipts ? "1:46" : "3:00"}</span>
    </a>
  );
}
