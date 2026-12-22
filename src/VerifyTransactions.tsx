import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Upload, RefreshCw, Check, X } from "lucide-react";
import { short } from "./model";
import type { verifyJournal } from "./journal.mts";
import TransactionShare from "./TransactionShare";

type Report = Awaited<ReturnType<typeof verifyJournal>>;
type Props = { address: string; t: (en: string, zh: string) => string };
export default function VerifyTransactions({ address, t }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const job = useRef<AbortController | null>(null);
  const [result, show] = useState<Report>();
  const [busy, working] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => () => job.current?.abort(), []);
  async function inspect(files: File[]) {
    if (!files.length || job.current) return;
    const task = new AbortController();
    job.current = task;
    working(true);
    show(undefined);
    fail("");
    try {
      if (files.length > 8 || files.some((f) => f.size > 32768))
        throw Error("BAD_FILE");
      const [{ parseJournals, verifyJournal }, { atBlock }] = await Promise.all(
        [import("./journal.mts"), import("./replay.mts")],
      );
      let bundle;
      try {
        bundle = parseJournals(await Promise.all(files.map((f) => f.text())));
      } catch {
        throw Error("BAD_FILE");
      }
      if (bundle.address !== address) throw Error("WRONG_SALE");
      task.signal.throwIfAborted();
      const report = await atBlock(
        task.signal,
        (r) => verifyJournal(bundle, r),
        undefined,
        true,
      );
      if (!task.signal.aborted) show(report);
    } catch (e) {
      if (!task.signal.aborted) fail(e instanceof Error ? e.message : "ERROR");
    } finally {
      if (job.current === task) {
        working(false);
        job.current = null;
      }
    }
  }
  const labels = {
    deploy: t("Deployment", "部署"),
    join: t("Bid", "认购"),
    settle: t("Settlement", "结算"),
    claim: t("Claim", "领取"),
  };
  return (
    <div className="proof-review">
      <input
        type="file"
        hidden
        multiple
        accept="application/json,.json"
        ref={picker}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files || []);
          e.currentTarget.value = "";
          void inspect(files);
        }}
      />
      {busy ? (
        <button
          onClick={() => {
            job.current?.abort();
            job.current = null;
            working(false);
          }}
        >
          <RefreshCw className="spin" />
          {t("Cancel review", "取消核验")}
          <X />
        </button>
      ) : (
        <button onClick={() => picker.current?.click()}>
          <Upload />
          {t("Verify transaction logs", "核验交易记录")}
        </button>
      )}
      <small>
        {t(
          "Choose up to eight exported logs for this round. Only public addresses and transaction hashes are sent to BSC Testnet. Claims cannot confirm decryption.",
          "可同时选择本轮最多 8 份交易记录。仅向测试网查询公开地址和交易哈希。领取记录不能证明已解密。",
        )}
      </small>
      {error && (
        <p role="alert">
          {error === "BAD_FILE"
            ? t(
                "Select transaction logs for one round, up to 32 KiB each.",
                "请选择同一轮次的交易记录，每份不超过 32 KiB。",
              )
            : error === "WRONG_SALE"
              ? t(
                  "This log belongs to a different round.",
                  "记录与当前轮次不一致。",
                )
              : t(
                  "Could not match every transaction. Check the records and network.",
                  "未能逐笔确认，请核对记录及网络。",
                )}
        </p>
      )}
      {result && (
        <div className="review-result">
          <b>
            {result.complete ? (
              <>
                <Check />
                {t("All steps verified", "全流程交易已核验")}
              </>
            ) : (
              t("Partial record", "记录不完整")
            )}{" "}
            · {result.transactions.length} {t("confirmed", "笔已确认")}
          </b>
          <small>
            {t("Checked at block", "核对区块")} #{result.block} ·{" "}
            {result.claims} / {result.participants} {t("claims", "领取")}
          </small>
          {result.transactions.map((tx) => (
            <a
              key={tx.hash}
              target="_blank"
              rel="noreferrer"
              className="tx-row"
              href={"https://testnet.bscscan.com/tx/" + tx.hash}
            >
              {labels[tx.action]} <code>{short(tx.hash)}</code>
              <ArrowUpRight />
            </a>
          ))}
          <TransactionShare
            address={result.address}
            items={result.transactions}
            t={t}
          />
        </div>
      )}
    </div>
  );
}
