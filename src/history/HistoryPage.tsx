import { Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link, useOutlet } from "react-router";
import type { Profile } from "../accounts/accounts";
import { useProfile } from "../accounts/profile-context";
import Nominal from "../Nominal";
import PageTitle from "../PageTitle";
import {
  emptyHistoryFilters,
  historyDate,
  historyDateError,
  historyEntries,
  historyGroups,
  historyKinds,
  matchingHistory,
  type HistoryEntry,
  type HistoryFilters,
} from "./history";

function entryLinkId(id: string) {
  return `history-entry-${id}`;
}

type FilterKey = Exclude<keyof HistoryFilters, "query">;
const filterLabels: Record<FilterKey, string> = {
  kind: "Jenis",
  categoryId: "Kategori",
  accountId: "Rekening",
  from: "Dari tanggal",
  to: "Sampai tanggal",
};

function accountCaption(profile: Profile, entry: HistoryEntry) {
  const source = profile.accounts.find(
    ({ id }) => id === entry.accountId,
  )?.name;
  const destination = profile.accounts.find(
    ({ id }) => id === entry.destinationId,
  )?.name;
  if (!entry.destinationId) return source;
  return (
    <>
      {source ?? "Rekening asal"} <span aria-hidden="true">→</span>
      <span className="sr-only">ke</span> {destination ?? "Rekening tujuan"}
    </>
  );
}

function HistoryRows({
  profile,
  entries,
  remember,
}: {
  profile: Profile;
  entries: readonly HistoryEntry[];
  remember: (event: MouseEvent<HTMLAnchorElement>, id: string) => void;
}) {
  return [...historyGroups(entries)].map(([date, rows]) => (
    <section
      key={date}
      className="history-date-group"
      aria-labelledby={`history-date-${date}`}
    >
      <h2 id={`history-date-${date}`}>
        <time dateTime={date}>{historyDate(date)}</time>
      </h2>
      <ul className="cash-ledger">
        {rows.map((row) => {
          const category = profile.categories.find(
            ({ id }) => id === row.categoryId,
          );
          return (
            <li key={row.id}>
              <Link
                id={entryLinkId(row.id)}
                to={`/riwayat/${row.id}`}
                className="cash-row"
                onClick={(event) => remember(event, row.id)}
              >
                <span>
                  <strong>{row.title}</strong>
                  <small>
                    {historyKinds[row.kind]}
                    {row.accountId && <> · {accountCaption(profile, row)}</>}
                  </small>
                  {category && (
                    <small>
                      {category.name}
                      {category.archivedAt && " (arsip)"}
                    </small>
                  )}
                  {row.party && <small>{row.party}</small>}
                </span>
                <span>
                  <Nominal
                    value={row.amount}
                    signed={row.cash && row.kind !== "transfer"}
                  />
                  {row.kind === "transfer" && (
                    <small className="cash-row-fee">
                      Biaya <Nominal value={row.fee} />
                    </small>
                  )}
                  {!row.cash && <small>Tanpa arus kas</small>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}

export default function HistoryPage() {
  const { state } = useProfile();
  const outlet = useOutlet();
  const detailOpen = Boolean(outlet);
  const [filters, setFilters] = useState(emptyHistoryFilters);
  const [showFilters, setShowFilters] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const returnPoint = useRef<{ y: number; id: string } | null>(null);
  const profile = state.status === "ready" ? state.profile : undefined;
  const allEntries = useMemo(
    () =>
      profile ? historyEntries(profile.transactions, profile.liabilities) : [],
    [profile],
  );
  const entries = useMemo(
    () => matchingHistory(allEntries, filters),
    [allEntries, filters],
  );
  const dateError = historyDateError(filters);
  const activeFilters = (Object.keys(filterLabels) as FilterKey[]).filter(
    (key) => filters[key],
  );

  useEffect(() => {
    if (detailOpen || !profile || !returnPoint.current) return;
    const point = returnPoint.current;
    const frame = requestAnimationFrame(() => {
      returnPoint.current = null;
      const previousLink = document.getElementById(entryLinkId(point.id));
      (previousLink ?? search.current)?.focus({ preventScroll: true });
      window.scrollTo(0, point.y);
    });
    return () => cancelAnimationFrame(frame);
  }, [detailOpen, profile]);

  function remember(event: MouseEvent<HTMLAnchorElement>, id: string) {
    if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
      returnPoint.current = { y: window.scrollY, id };
    }
  }

  function update<K extends keyof HistoryFilters>(
    field: K,
    value: HistoryFilters[K],
  ) {
    setFilters((current) => ({ ...current, [field]: value }));
  }

  function reset() {
    setFilters(emptyHistoryFilters);
    search.current?.focus();
  }

  function filterCaption(key: FilterKey) {
    if (key === "kind") return filters.kind ? historyKinds[filters.kind] : "";
    if (key === "accountId")
      return (
        profile?.accounts.find(({ id }) => id === filters.accountId)?.name ??
        "Rekening"
      );
    if (key === "categoryId")
      return (
        profile?.categories.find(({ id }) => id === filters.categoryId)?.name ??
        "Kategori"
      );
    return filters[key];
  }

  return (
    <div className="history-layout" data-detail={detailOpen || undefined}>
      <div className="history-list-pane">
        {detailOpen ? (
          <h2 className="page-title">Riwayat</h2>
        ) : (
          <PageTitle title="Riwayat" />
        )}
        <section className="panel history-panel" aria-label="Daftar transaksi">
          <div className="history-controls">
            <label className="sr-only" htmlFor="history-query">
              Cari transaksi
            </label>
            <div className="history-search">
              <Search size={18} aria-hidden="true" />
              <input
                id="history-query"
                ref={search}
                type="search"
                className="control"
                value={filters.query}
                onChange={(event) => update("query", event.target.value)}
                placeholder="Cari judul, catatan, atau pihak"
              />
            </div>
            <button
              className="control"
              type="button"
              aria-expanded={showFilters}
              aria-controls="history-filters"
              onClick={() => setShowFilters((value) => !value)}
            >
              <SlidersHorizontal size={18} aria-hidden="true" />
              Filter{activeFilters.length > 0 && ` (${activeFilters.length})`}
            </button>
          </div>
          <fieldset
            id="history-filters"
            className="history-filters"
            hidden={!showFilters}
          >
            <legend className="sr-only">Filter riwayat</legend>
            <div className="account-field">
              <label htmlFor="history-kind">Jenis</label>
              <select
                id="history-kind"
                className="control"
                value={filters.kind}
                onChange={(event) =>
                  update("kind", event.target.value as HistoryFilters["kind"])
                }
              >
                <option value="">Semua jenis</option>
                {Object.entries(historyKinds).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="account-field">
              <label htmlFor="history-category">Kategori</label>
              <select
                id="history-category"
                className="control"
                value={filters.categoryId}
                onChange={(event) => update("categoryId", event.target.value)}
              >
                <option value="">Semua kategori</option>
                {(["income", "expense"] as const).map((kind) => (
                  <optgroup key={kind} label={historyKinds[kind]}>
                    {profile?.categories
                      .filter((row) => row.kind === kind)
                      .toSorted((a, b) => a.name.localeCompare(b.name, "id"))
                      .map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name}
                          {row.archivedAt && " (arsip)"}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="account-field">
              <label htmlFor="history-account">Rekening</label>
              <select
                id="history-account"
                className="control"
                value={filters.accountId}
                onChange={(event) => update("accountId", event.target.value)}
              >
                <option value="">Semua rekening</option>
                {profile?.accounts
                  .toSorted((a, b) => a.name.localeCompare(b.name, "id"))
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                      {row.archivedAt && " (arsip)"}
                    </option>
                  ))}
              </select>
            </div>
            {(["from", "to"] as const).map((key) => (
              <div key={key} className="account-field">
                <label htmlFor={`history-${key}`}>{filterLabels[key]}</label>
                <input
                  id={`history-${key}`}
                  className="control"
                  type="date"
                  value={filters[key]}
                  aria-invalid={Boolean(dateError)}
                  aria-describedby={
                    dateError ? "history-date-error" : undefined
                  }
                  onChange={(event) => update(key, event.target.value)}
                />
              </div>
            ))}
          </fieldset>
          {(activeFilters.length > 0 || Boolean(filters.query)) && (
            <div className="history-chips" aria-label="Filter aktif">
              {activeFilters.map((key) => (
                <button
                  key={key}
                  className="control history-chip"
                  type="button"
                  aria-label={`Hapus filter ${filterLabels[key]}: ${filterCaption(key)}`}
                  onClick={() => {
                    update(key, "");
                    search.current?.focus();
                  }}
                >
                  {filterLabels[key]}: {filterCaption(key)}{" "}
                  <X size={16} aria-hidden="true" />
                </button>
              ))}
              <button className="control" type="button" onClick={reset}>
                Reset filter
              </button>
            </div>
          )}
          {dateError ? (
            <p id="history-date-error" role="alert" className="field-error">
              {dateError}
            </p>
          ) : state.status === "loading" ? (
            <p role="status">Membuka riwayat…</p>
          ) : state.status === "error" ? null : entries.length === 0 ? (
            <p>
              {filters.query.trim() || activeFilters.length
                ? "Tidak ada hasil."
                : "Belum ada transaksi."}
            </p>
          ) : (
            profile && (
              <HistoryRows
                profile={profile}
                entries={entries}
                remember={remember}
              />
            )
          )}
        </section>
      </div>
      {detailOpen && <div className="history-detail-pane">{outlet}</div>}
    </div>
  );
}
