import { useEffect, useState, lazy, Suspense } from "react";
import { ArrowLeft, Globe2, ShieldCheck } from "lucide-react";
import { proofQuery, threeQuery } from "./journalUrl.mts";
import "./transactionReview.css";

const GuidedReview = lazy(() => import("./GuidedReview"));
const TransactionReview = lazy(() => import("./TransactionReview"));
type Props = {
  t: (a: string, b: string) => string;
  toggleLanguage: () => void;
  view: "transactions" | "rehearsal" | "proof" | "three";
};

export default function ReadOnly({ t, toggleLanguage, view }: Props) {
  const rehearsal = view === "rehearsal";
  const featured = view === "proof" || view === "three" ? view : undefined;
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (featured) return;
    const change = () => refresh((n) => n + 1);
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, [featured]);
  useEffect(() => {
    document.title =
      featured === "three"
        ? t(
            "Verify three wallets · BlindLaunch",
            "核验三钱包实测 · BlindLaunch",
          )
        : featured
          ? t(
              "Verify a completed round · BlindLaunch",
              "核验已完成轮次 · BlindLaunch",
            )
          : rehearsal
            ? t("Testnet rehearsal · BlindLaunch", "测试网演练 · BlindLaunch")
            : t("Transaction review · BlindLaunch", "交易核验 · BlindLaunch");
  }, [rehearsal, featured, t]);
  return (
    <>
      <header>
        <div className="frame bar">
          <a href={location.pathname} className="brand">
            <img src="/mark.svg" alt="" />
            BlindLaunch
          </a>
          <div className="tools">
            <button className="lang" onClick={toggleLanguage}>
              <Globe2 />
              {t("中文", "EN")}
            </button>
          </div>
        </div>
      </header>
      <main className="frame tx-review">
        <div className="between tx-nav">
          <a href={location.pathname + (featured ? "" : "#testnet")}>
            <ArrowLeft />
            {featured ? t("Try a bid", "模拟认购") : t("Testnet", "测试网")}
          </a>
          <span>
            <ShieldCheck />
            {t("Read only", "只读核验")} · BSC Testnet · 97
          </span>
        </div>
        {featured && (
          <nav
            className="proof-rounds"
            aria-label={t("Testnet rounds", "测试网轮次")}
          >
            <a
              href={threeQuery}
              aria-current={featured === "three" ? "page" : undefined}
            >
              {t("3 wallets · 8 transactions", "三钱包 · 8 笔交易")}
            </a>
            <a
              href={proofQuery}
              aria-current={featured === "proof" ? "page" : undefined}
            >
              {t("1 wallet · 4 transactions", "单钱包 · 4 笔交易")}
            </a>
          </nav>
        )}
        <Suspense fallback={<p role="status">{t("Loading…", "载入中…")}</p>}>
          {rehearsal ? (
            <GuidedReview key={revision} fragment={location.hash} t={t} />
          ) : (
            <TransactionReview
              key={revision}
              fragment={featured ? "" : location.hash}
              featured={featured}
              t={t}
            />
          )}
        </Suspense>
      </main>
    </>
  );
}
