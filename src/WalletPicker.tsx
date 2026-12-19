import { useEffect, useRef, useState } from "react";
import { ChevronRight, RefreshCw, Wallet, X } from "lucide-react";
import {
  discoverWallets,
  requestWallets,
  watchWallets,
  type BrowserWallet,
  type WalletChoice,
} from "./wallets";

export function useWalletPicker(
  active: boolean,
  connect: (wallet: BrowserWallet, name: string) => void,
  t: (en: string, zh: string) => string,
  demo: () => void,
) {
  const [choices, setChoices] = useState<WalletChoice[]>([]);
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const retry = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!active) {
      setOpen(false);
      setChoices([]);
      return;
    }
    const update = () => setChoices(discoverWallets());
    const stop = watchWallets(update);
    const timer = window.setTimeout(update, 800);
    return () => {
      stop();
      clearTimeout(timer);
      clearTimeout(retry.current);
    };
  }, [active]);
  useEffect(() => {
    if (!open) return;
    const el = dialog.current!;
    el.showModal();
    // Some extensions inject a global late without emitting an event.
    const poll = window.setInterval(() => {
      const next = discoverWallets();
      setChoices((prev) =>
        prev.length === next.length &&
        prev.every(
          (w, i) => w.provider === next[i].provider && w.name === next[i].name,
        )
          ? prev
          : next,
      );
    }, 600);
    return () => {
      clearInterval(poll);
      el.close();
    };
  }, [open]);

  function rescan() {
    setChoices(requestWallets());
    setChecking(true);
    clearTimeout(retry.current);
    retry.current = window.setTimeout(() => {
      setChoices(discoverWallets());
      setChecking(false);
    }, 800);
  }
  function start() {
    if (!active) return;
    const found = requestWallets();
    setChoices(found);
    if (found.length === 1) {
      connect(found[0].provider, found[0].name);
      return;
    }
    setChecking(false);
    setOpen(true);
  }

  return {
    start,
    label:
      choices.length === 1
        ? choices[0].name
        : choices.length > 1
          ? t("Choose a wallet", "选择钱包")
          : "",
    picker: open && (
      <dialog
        ref={dialog}
        className="wallet-picker"
        aria-labelledby="wallet-title"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === dialog.current) setOpen(false);
        }}
      >
        <article>
          <div className="title">
            <h2 id="wallet-title">{t("Connect wallet", "连接钱包")}</h2>
            <button
              aria-label={t("Close", "关闭")}
              onClick={() => setOpen(false)}
            >
              <X size={17} />
            </button>
          </div>
          <div aria-live="polite">
            {choices.length ? (
              <>
                <p>
                  {t(
                    "Choose a browser wallet for BSC Testnet (97).",
                    "请选择要连接 BSC 测试网（97）的钱包。",
                  )}
                </p>
                {choices.map(({ provider, name }, index) => (
                  <button
                    className="wallet-option"
                    key={index}
                    onClick={() => {
                      setOpen(false);
                      connect(provider, name);
                    }}
                  >
                    <Wallet size={19} />
                    <b>
                      {name || t("Browser wallet", "浏览器钱包")}
                      {choices.filter((w) => w.name === name).length > 1
                        ? " · " + (index + 1)
                        : ""}
                    </b>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </>
            ) : (
              <>
                <p>
                  {t(
                    "This tab cannot see a wallet yet.",
                    "此页面还没有识别到钱包。",
                  )}
                </p>
                <ol>
                  <li>
                    {t(
                      "Open OKX Wallet or MetaMask in this browser and unlock it.",
                      "点击浏览器工具栏里的 OKX Wallet 或 MetaMask 并解锁。",
                    )}
                  </li>
                  <li>
                    {t(
                      "Check that the extension can access this site.",
                      "请在扩展设置中允许访问本站",
                    )}{" "}
                    <bdi>{location.hostname}</bdi>
                  </li>
                  <li>
                    {t(
                      "Check again below. Reload this tab if you changed site access.",
                      "点击下方重新检测。若刚改过网站权限，请刷新当前标签页。",
                    )}
                  </li>
                </ol>
              </>
            )}
          </div>
          <button className="wallet-retry" onClick={rescan} disabled={checking}>
            <RefreshCw size={15} className={checking ? "spin" : ""} />
            {checking
              ? t("Checking…", "检测中…")
              : t("Check again", "重新检测钱包")}
          </button>
          {!choices.length && (
            <button
              className="try-demo"
              onClick={() => {
                setOpen(false);
                demo();
              }}
            >
              {t("Try a local demo without a wallet", "无需钱包，先试本地演示")}
            </button>
          )}
        </article>
      </dialog>
    ),
  };
}
