import type { RecordLink, Action } from "./journal.mts";
import { ArrowUpRight, Check, Download } from "lucide-react";
import { short } from "./model";
import TransactionShare from "./TransactionShare";

export default function TransactionList({
  items,
  stored,
  reviewed = false,
  address,
  t,
}: {
  items: RecordLink[];
  stored: boolean;
  reviewed?: boolean;
  address: string;
  t: (en: string, zh: string) => string;
}) {
  if (!address || items.length === 0) return null;
  const names: Record<Action, string> = {
    deploy: t("Deployment", "部署"),
    join: t("Bid", "认购"),
    settle: t("Settlement", "结算"),
    claim: t("Claim", "领取"),
  };
  const data = JSON.stringify(
    {
      schema: "blindlaunch-transactions-v1",
      chainId: 97,
      address,
      transactions: items.map(({ action, hash, block }) => ({
        action,
        hash,
        block,
      })),
    },
    null,
    2,
  );
  return (
    <section className="tx-list">
      <div className="between">
        <b>
          {reviewed
            ? t("Verified links", "已核对记录")
            : t("Confirmed in this session", "本次操作已确认")}{" "}
          · {items.length}
        </b>
        <a
          download={
            "BlindLaunch-transactions-" +
            items[items.length - 1].hash.slice(2, 12) +
            ".json"
          }
          href={
            "data:application/json;charset=utf-8," + encodeURIComponent(data)
          }
        >
          <Download />
          {t("Save links", "导出记录")}
        </a>
      </div>
      {items.map((item) => (
        <a
          className="tx-row"
          key={item.hash}
          href={"https://testnet.bscscan.com/tx/" + item.hash}
          target="_blank"
          rel="noreferrer"
        >
          <Check />
          {names[item.action]} <span>#{item.block}</span>
          <code>{short(item.hash)}</code>
          <ArrowUpRight />
        </a>
      ))}
      {items.some((item) => item.action === "claim") && (
        <TransactionShare address={address} items={items} t={t} />
      )}
      <small>
        {stored
          ? t(
              "This tab keeps public links only. Export before closing or disconnecting.",
              "本标签页仅暂存公开交易信息。关闭页面或断开钱包前请导出。",
            )
          : t(
              "Storage unavailable. Export before refreshing or leaving.",
              "无法暂存记录，请在刷新或离开前导出。",
            )}
      </small>
    </section>
  );
}
