import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation } from "react-router";
import type { Profile } from "../accounts/accounts";
import { historyDate } from "../history/history";
import Nominal from "../Nominal";
import { GoldWeight } from "./holdings";
import { isGoldRow } from "./gold-row";

export default function GoldHistory({
  profile,
  detailOpen,
}: {
  profile: Profile;
  detailOpen: boolean;
}) {
  const location = useLocation();
  const returnNotice =
    typeof location.state?.notice === "string"
      ? location.state.notice
      : undefined;
  const deletedGoldId =
    typeof location.state?.deletedGoldId === "string"
      ? location.state.deletedGoldId
      : undefined;
  const [brand, setBrand] = useState("");
  const [action, setAction] = useState("");
  const filter = useRef<HTMLSelectElement>(null);
  const returnPoint = useRef<{ id: string; y: number } | null>(null);
  const transactions = profile.transactions.filter(isGoldRow);
  const brands = [
    ...new Set([
      ...profile.goldOpenings.map((row) => row.brand),
      ...transactions.map((row) => row.gold.brand),
    ]),
  ].sort((a, b) => a.localeCompare(b, "id-ID"));
  const [previousBrands, setPreviousBrands] = useState(brands);
  if (
    previousBrands.length !== brands.length ||
    previousBrands.some((item, index) => item !== brands[index])
  ) {
    setPreviousBrands(brands);
    if (brand && !brands.includes(brand)) setBrand("");
  }
  const activeBrand = brand && brands.includes(brand) ? brand : "";
  const rows = transactions
    .filter(
      (row) =>
        (!activeBrand || row.gold.brand === activeBrand) &&
        (!action || action === row.kind),
    )
    .toSorted(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.createdAt.localeCompare(a.createdAt) ||
        b.id.localeCompare(a.id),
    );
  const openings = profile.goldOpenings.filter(
    (row) =>
      (!activeBrand || row.brand === activeBrand) &&
      (!action || action === "opening"),
  );

  useEffect(() => {
    if (detailOpen || !returnPoint.current) return;
    const point = returnPoint.current;
    if (
      deletedGoldId === point.id &&
      profile.transactions.some((row) => isGoldRow(row) && row.id === point.id)
    ) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (returnPoint.current !== point) return;
      returnPoint.current = null;
      (
        document.getElementById(`gold-history-${point.id}`) ?? filter.current
      )?.focus({ preventScroll: true });
      window.scrollTo(0, point.y);
    });
    return () => cancelAnimationFrame(frame);
  }, [detailOpen, profile, deletedGoldId]);
  function remember(event: MouseEvent<HTMLAnchorElement>, id: string) {
    if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey)
      returnPoint.current = { id, y: window.scrollY };
  }

  return (
    <section className="panel cash-editor" aria-label="Riwayat emas">
      <h2>Riwayat emas</h2>
      <div className="history-filters">
        <div className="account-field">
          <label htmlFor="gold-filter-brand">Filter merek</label>
          <select
            ref={filter}
            id="gold-filter-brand"
            className="control"
            value={activeBrand}
            onChange={(e) => setBrand(e.target.value)}
          >
            <option value="">Semua merek</option>
            {brands.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
        <div className="account-field">
          <label htmlFor="gold-filter-action">Filter aksi</label>
          <select
            id="gold-filter-action"
            className="control"
            value={action}
            onChange={(e) => setAction(e.target.value)}
          >
            <option value="">Semua aksi</option>
            <option value="opening">Saldo awal</option>
            <option value="gold_buy">Beli emas</option>
            <option value="gold_sell">Jual emas</option>
          </select>
        </div>
      </div>
      {!rows.length && !openings.length && <p>Tidak ada riwayat emas.</p>}
      <ul className="cash-ledger">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              id={`gold-history-${row.id}`}
              to={`/emas/${row.id}`}
              state={{ returnNotice }}
              className="cash-row"
              onClick={(event) => remember(event, row.id)}
            >
              <span>
                <strong>{row.title}</strong>
                <small>
                  <time dateTime={row.date}>{historyDate(row.date)}</time> ·{" "}
                  {profile.accounts.find(
                    (account) => account.id === row.accountId,
                  )?.name ?? "Rekening"}
                </small>
                <small className="gold-history-value">
                  Berat <GoldWeight units={row.gold.weightUnits} />
                </small>
                <small className="gold-history-value">
                  Harga saat transaksi <Nominal value={row.gold.pricePerGram} />{" "}
                  /gram
                </small>
              </span>
              <span>
                <Nominal
                  value={row.kind === "gold_buy" ? -row.amount : row.amount}
                  signed
                />
              </span>
            </Link>
          </li>
        ))}
        {openings.map((row) => (
          <li key={row.id} className="cash-row">
            <span>
              <strong>Saldo awal {row.brand}</strong>
              <small>
                <time dateTime={profile.settings!.startDate}>
                  {historyDate(profile.settings!.startDate)}
                </time>{" "}
                · Tanpa arus kas
              </small>
              <small className="gold-history-value">
                Berat <GoldWeight units={row.weightUnits} />
              </small>
            </span>
            <span>Tanpa rekening</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
