import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { Link, useLocation, useOutlet } from "react-router";
import { useProfile } from "../accounts/profile-context";
import PageTitle from "../PageTitle";
import {
  GoldBrandDetails,
  GoldPricePanel,
  GoldValuationSummary,
} from "./GoldPortfolio";
import GoldPriceChart from "./GoldPriceChart";
import GoldManualPrices from "./GoldManualPrices";
import GoldOpenings from "./GoldOpenings";
import GoldHistory from "./GoldHistory";
import { GoldWeight } from "./holdings";
import { useGoldValuation } from "./useGoldValuation";

export default function GoldPage() {
  const { state } = useProfile();
  const profile = state.status === "ready" ? state.profile : undefined;
  const { holdings, valuation, today } = useGoldValuation(profile);
  const outlet = useOutlet();
  const location = useLocation();
  const detailOpen = Boolean(outlet);
  const onNewForm = location.pathname === "/emas/baru";
  const formAction =
    new URLSearchParams(location.search).get("aksi") === "jual"
      ? "jual"
      : "beli";
  const actionLinkState = onNewForm
    ? location.state
    : { returnTo: "/emas", fromHistory: true };
  const returnPoint = useRef<{ y: number; action: "beli" | "jual" } | null>(
    null,
  );
  const [activeEditor, setActiveEditor] = useState<"opening" | "manual" | null>(
    null,
  );
  const setOpeningActive = useCallback((active: boolean) => {
    setActiveEditor((current) =>
      active ? "opening" : current === "opening" ? null : current,
    );
  }, []);
  const setManualActive = useCallback((active: boolean) => {
    setActiveEditor((current) =>
      active ? "manual" : current === "manual" ? null : current,
    );
  }, []);

  useEffect(() => {
    if (!onNewForm || !returnPoint.current) return;
    if (returnPoint.current.action === formAction) return;
    returnPoint.current = { ...returnPoint.current, action: formAction };
  }, [formAction, onNewForm]);

  useEffect(() => {
    if (detailOpen || !returnPoint.current) return;
    const point = returnPoint.current;
    const frame = requestAnimationFrame(() => {
      if (returnPoint.current !== point) return;
      returnPoint.current = null;
      const control = document.getElementById(
        point.action === "beli" ? "gold-buy-link" : "gold-sell-link",
      );
      control?.focus({ preventScroll: true });
      window.scrollTo(0, point.y);
    });
    return () => cancelAnimationFrame(frame);
  }, [detailOpen]);

  function remember(
    event: MouseEvent<HTMLAnchorElement>,
    action: "beli" | "jual",
  ) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey ||
      event.button !== 0
    )
      return;
    if (onNewForm) return;
    returnPoint.current = { y: window.scrollY, action };
  }

  return (
    <div className="history-layout" data-detail={detailOpen || undefined}>
      <div className="history-list-pane">
        {detailOpen ? (
          <h2 className="page-title">Tabungan emas</h2>
        ) : (
          <PageTitle title="Tabungan emas" />
        )}
        <div className="gold-valuation-grid">
          <section className="panel cash-editor" aria-label="Kepemilikan emas">
            {state.status === "loading" ? (
              <p role="status">Memuat kepemilikan emas…</p>
            ) : state.status === "error" ? (
              <p>
                Kepemilikan emas belum dapat dimuat. Gunakan Coba lagi di atas.
              </p>
            ) : !profile?.settings ? (
              <>
                <p>Siapkan profil untuk melihat kepemilikan emas.</p>
                <Link className="text-link" to="/mulai">
                  Mulai mencatat
                </Link>
              </>
            ) : holdings === null ? (
              <p role="alert">
                Saldo emas belum dapat dihitung. Data Anda tetap tersimpan.
              </p>
            ) : holdings ? (
              <>
                <h2>Total berat</h2>
                <p>
                  <GoldWeight units={holdings.total} />
                </p>
                {holdings.total === 0 && <p>Sudah punya emas?</p>}
                {valuation ? (
                  <>
                    <GoldValuationSummary valuation={valuation} today={today} />
                    <GoldBrandDetails valuation={valuation} />
                  </>
                ) : (
                  <p role="alert">
                    Valuasi emas belum dapat dihitung. Data Anda tetap
                    tersimpan.
                  </p>
                )}
                <div className="account-actions">
                  <Link
                    id="gold-buy-link"
                    className="primary-action"
                    to="/emas/baru?aksi=beli"
                    replace={onNewForm}
                    state={actionLinkState}
                    onClick={(event) => remember(event, "beli")}
                  >
                    Beli emas
                  </Link>
                  <Link
                    id="gold-sell-link"
                    className="control"
                    to="/emas/baru?aksi=jual"
                    replace={onNewForm}
                    state={actionLinkState}
                    onClick={(event) => remember(event, "jual")}
                  >
                    Jual emas
                  </Link>
                </div>
                <GoldOpenings
                  key={detailOpen ? "detail" : "list"}
                  profile={profile}
                  detailOpen={detailOpen}
                  blockedByOtherEditor={activeEditor === "manual"}
                  onEditorActiveChange={setOpeningActive}
                />
              </>
            ) : null}
          </section>
          {profile?.settings && holdings && valuation && (
            <div className="gold-side-column">
              <GoldPricePanel valuation={valuation} today={today} />
              <GoldPriceChart valuation={valuation} today={today} />
            </div>
          )}
        </div>
        {profile?.settings && holdings && (
          <>
            <GoldManualPrices
              key={detailOpen ? "detail" : "list"}
              profile={profile}
              heldBrands={[...holdings.byBrand.keys()]}
              detailOpen={detailOpen}
              blockedByOtherEditor={activeEditor === "opening"}
              onEditorActiveChange={setManualActive}
            />
            <GoldHistory profile={profile} detailOpen={detailOpen} />
          </>
        )}
      </div>
      {detailOpen && <div className="history-detail-pane">{outlet}</div>}
    </div>
  );
}
