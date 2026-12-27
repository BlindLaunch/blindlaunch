import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import type { RecordLink } from "./journal.mts";
import {
  proofQuery,
  threeQuery,
  reviewQuery,
  transactionFragment,
} from "./journalUrl.mts";
import type { PublishedView } from "./publishedRound.mts";
import "./transactionShare.css";

type Props = {
  address: string;
  items: RecordLink[];
  t: (a: string, b: string) => string;
  viewer?: boolean;
  featured?: PublishedView;
};

export default function TransactionShare({
  address,
  items,
  t,
  viewer,
  featured,
}: Props) {
  let fragment;
  try {
    fragment = transactionFragment(address, items);
  } catch {
    return null;
  }
  const link =
    location.origin +
    location.pathname +
    (featured === "three"
      ? threeQuery
      : featured
        ? proofQuery
        : reviewQuery + fragment);
  return <Share key={link} link={link} t={t} viewer={viewer} />;
}

function Share({
  link,
  t,
  viewer,
}: Pick<Props, "t" | "viewer"> & { link: string }) {
  const [status, set] = useState<"copied" | "manual">();
  useEffect(() => {
    if (status !== "copied") return;
    const id = window.setTimeout(() => set(undefined), 2600);
    return () => window.clearTimeout(id);
  }, [status]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      set("copied");
    } catch {
      set("manual");
    }
  };
  return (
    <div className="tx-share">
      <div>
        <button type="button" onClick={copy} aria-live="polite">
          {status === "copied" ? (
            <>
              <Check />
              {t("Link copied", "已复制链接")}
            </>
          ) : (
            <>
              <Copy />
              {t("Copy transaction link", "复制交易核验链接")}
            </>
          )}
        </button>
        {!viewer && (
          <a href={link} target="_blank" rel="noreferrer">
            {t("Review", "核验")}
            <ArrowUpRight />
          </a>
        )}
      </div>
      {status === "manual" && (
        <input
          autoFocus
          readOnly
          value={link}
          aria-label={t("Copy this link manually", "请手动复制核验链接")}
          onFocus={(e) => e.currentTarget.select()}
          onClick={(e) => e.currentTarget.select()}
        />
      )}
      <p>
        {t(
          "Anyone with the link can look up the public wallet addresses. It contains no bid amounts.",
          "链接仅含公开交易信息，可据此查询钱包地址，不含认购金额。",
        )}
      </p>
    </div>
  );
}
