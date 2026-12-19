import { usePublicRound, type PublicView } from "./usePublicRound";
import {
  ArrowUpRight,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { short } from "./model";
import VerifyTransactions from "./VerifyTransactions";

type Props = {
  addr: string;
  t: (en: string, zh: string) => string;
  open?: (address: string) => void;
};
export default function PublicRoundPanel(props: Props) {
  const view = usePublicRound(props.addr);
  return <RoundInspector {...props} view={view} />;
}

export function RoundInspector({
  addr,
  t,
  open,
  view,
  locked,
}: Props & { view: PublicView; locked?: boolean }) {
  const { input, setInput, round, error, busy, fail, refresh } = view;
  const explorer = "https://testnet.bscscan.com/";
  const status =
    error === "STALE"
      ? t(
          "The node returned an older or conflicting block. Refresh before connecting.",
          "节点返回过期或不一致的区块。请刷新后再连接。",
        )
      : error === "BAD_ADDRESS"
        ? t(
            "Enter a valid BSC testnet contract address.",
            "请输入有效的 BSC 测试网合约地址。",
          )
        : error === "NO_SALE"
          ? t(
              "No contract at this address on chain 97.",
              "测试网此地址尚无合约。",
            )
          : error === "UNKNOWN_SALE"
            ? t(
                "This contract does not match either BlindLaunch build.",
                "合约代码与本版的两种轮次均不匹配。",
              )
            : t(
                "Could not confirm this snapshot. Check the network and retry.",
                "无法确认本次快照，请检查网络后重试。",
              );
  return (
    <section className="panel watch">
      <div className="title">
        <h2>{t("Inspect a round", "查看公开轮次")}</h2>
        <span className="pill">
          <ShieldCheck />
          {t("Read only", "只读")}
        </span>
      </div>
      {open ? (
        <>
          <p>
            {addr
              ? t(
                  "Inspect another invitation or refresh the public snapshot. No wallet needed.",
                  "可查看其他邀请，或刷新当前轮次的公开快照。无需钱包。",
                )
              : t(
                  "Check a deployed contract and its public seats without connecting a wallet.",
                  "无需钱包。核对已部署的合约代码、参与席位和领取状态。",
                )}
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy || locked) return;
              if (input.trim() === addr && addr) {
                refresh();
                return;
              }
              const field = e.currentTarget.querySelector("input")!;
              const current = () =>
                field.isConnected && !field.disabled && field.value === input;
              try {
                const { normalizeSale } = await import("./publicRound.mts");
                if (!current()) return;
                let candidate = input.trim();
                if (/^https?:/i.test(candidate)) {
                  const link = new URL(candidate);
                  if (
                    link.username ||
                    link.password ||
                    link.origin !== location.origin ||
                    link.pathname !== location.pathname ||
                    link.searchParams.getAll("sale").length !== 1
                  )
                    throw Error("BAD_ADDRESS");
                  candidate = link.searchParams.get("sale") || "";
                }
                const address = normalizeSale(candidate);
                if (address === addr) refresh();
                else open(address);
              } catch {
                if (current()) fail("BAD_ADDRESS");
              }
            }}
          >
            <input
              aria-label={t("Contract address", "合约地址")}
              value={input}
              autoComplete="off"
              placeholder={t(
                "0x… or invitation link",
                "0x… 合约地址或邀请链接",
              )}
              maxLength={512}
              disabled={!!locked || (busy && !round)}
              onChange={(e) => setInput(e.target.value)}
            />
            <button
              className="pair-action"
              disabled={!input.trim() || busy || locked}
            >
              {busy || round ? (
                <RefreshCw className={busy ? "spin" : ""} />
              ) : (
                <Search />
              )}
              {busy
                ? t("Checking", "核对中")
                : round
                  ? t("Refresh", "刷新")
                  : t("Inspect", "查看")}
            </button>
          </form>
        </>
      ) : (
        <button
          type="button"
          className="inspect-saved"
          onClick={() => refresh()}
          disabled={busy}
        >
          <RefreshCw className={busy ? "spin" : ""} />
          {busy ? t("Checking", "核对中") : t("Refresh seats", "刷新席位")}
        </button>
      )}
      {error ? (
        <p role="alert">{status}</p>
      ) : round && round.address.toLowerCase() === addr.toLowerCase() ? (
        <div className="watch-result" role="status">
          <div className="between">
            <b>
              {round.guided
                ? t("Guided", "单钱包演示")
                : t("Standard", "普通轮次")}{" "}
              ·{" "}
              {round.settled
                ? t("Settled", "已结算")
                : t("Unsettled", "未结算")}
            </b>
            <a
              href={explorer + "block/" + round.block}
              target="_blank"
              rel="noreferrer"
            >
              #{round.block}
              <ArrowUpRight />
            </a>
          </div>
          {round.seats.map(({ user, example, claimed }) => (
            <div className="between" key={user}>
              <a
                href={explorer + "address/" + user}
                target="_blank"
                rel="noreferrer"
              >
                {short(user)}
                <ArrowUpRight />
              </a>
              <span>
                {example
                  ? t("Public example", "公开示例")
                  : claimed
                    ? t("Claimed", "已领取")
                    : t("Joined", "已认购")}
              </span>
            </div>
          ))}
          <div className="between">
            <b>
              {round.settled && round.eligible > 0 ? (
                <>
                  {t("Claims", "实际参与者已领取")} {round.claims} /{" "}
                  {round.eligible}
                </>
              ) : (
                <>
                  {t("Personal bids", "个人认购")} {round.eligible}
                </>
              )}
            </b>
            <a
              download={"BlindLaunch-public-" + round.block + ".json"}
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(JSON.stringify(round, null, 2))
              }
            >
              <Download />
              {t("Save snapshot", "下载快照")}
            </a>
          </div>
          <VerifyTransactions
            key={round.address}
            address={round.address}
            t={t}
          />
        </div>
      ) : (
        !busy && (
          <small>
            {t(
              "Paste the sale address from a testnet invitation. A local simulation has no address. A claim event alone cannot establish that a wallet decrypted its receipt.",
              "请输入测试网邀请链接中的轮次合约地址。本地模拟没有合约地址。领取记录无法证明钱包已完成解密。",
            )}
          </small>
        )
      )}
    </section>
  );
}
