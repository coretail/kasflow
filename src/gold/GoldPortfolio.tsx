import { useState } from "react";
import { historyDate } from "../history/history";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import { useGoldPrices } from "./gold-price-context";
import { GoldWeight } from "./holdings";
import {
  goldEstimateUnavailable,
  type GoldBrandValuation,
  type GoldValuation,
} from "./valuation";

const percentFormat = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function percentText(value: number): string {
  return `${percentFormat.format(value)}%`;
}

function Percent({ value }: { value: number | null }) {
  const { hideAmounts } = usePreferences();
  if (value === null) return null;
  if (hideAmounts) {
    return (
      <span className="nominal">
        <span aria-hidden="true">••••</span>
        <span className="sr-only">Persentase disembunyikan</span>
      </span>
    );
  }
  return <span className="nominal">({percentText(value)})</span>;
}

function GainResult({
  value,
  percent,
  unavailable = false,
}: {
  value: number | null;
  percent?: number | null;
  unavailable?: boolean;
}) {
  const { hideAmounts } = usePreferences();
  if (hideAmounts) {
    return (
      <span className="nominal">
        <span aria-hidden="true">••••</span>
        <span className="sr-only">Hasil investasi disembunyikan</span>
      </span>
    );
  }
  if (value === null)
    return <span>{unavailable ? "Tidak tersedia" : "Belum diketahui"}</span>;
  const label = value > 0 ? "Laba" : value < 0 ? "Rugi" : "Laba/rugi";
  return (
    <>
      {value !== 0 && <span>{label} </span>}
      <Nominal value={value} signed />
      {percent !== undefined && (
        <>
          {" "}
          <Percent value={percent} />
        </>
      )}
    </>
  );
}

function goldPriceDateText(
  valuation: GoldValuation,
  today: string,
): string | null {
  const range = valuation.priceDateRange;
  if (!range) return null;
  if (valuation.datesMixed) {
    return `Rentang harga · ${historyDate(range.start)} – ${historyDate(range.end)}`;
  }
  return range.end === today
    ? `Harga hari ini · ${historyDate(range.end)}`
    : `Harga terakhir · ${historyDate(range.end)}`;
}

export function GoldEstimateNote({
  valuation,
  today,
}: {
  valuation: GoldValuation;
  today: string;
}) {
  const dateText = goldPriceDateText(valuation, today);
  return (
    <>
      {valuation.coverage === "partial" && valuation.pricedBrandCount > 0 && (
        <p>
          Estimasi parsial · {valuation.pricedBrandCount} dari{" "}
          {valuation.heldBrandCount} merek
        </p>
      )}
      {valuation.coverage === "partial" &&
        valuation.pricedBrandCount === 0 &&
        valuation.missingBrands.length === valuation.heldBrandCount && (
          <p>Belum ada harga untuk merek yang dimiliki.</p>
        )}
      {valuation.missingBrands.length > 0 && (
        <p>Belum tercakup: {valuation.missingBrands.join(", ")}.</p>
      )}
      {valuation.estimateUnavailableBrands.length > 0 && (
        <p>
          Estimasi tidak tersedia:{" "}
          {valuation.estimateUnavailableBrands.join(", ")}.
        </p>
      )}
      {valuation.totalEstimateOverflow && (
        <p>Total estimasi tidak tersedia karena melebihi batas perhitungan.</p>
      )}
      {dateText && <p>{dateText}</p>}
      {valuation.hasStalePrice && (
        <p>Harga kedaluwarsa; publikasi terakhir lebih dari tiga hari.</p>
      )}
    </>
  );
}

function MissingCostLink() {
  return (
    <a className="text-link" href="#gold-openings">
      Lengkapi modal awal
    </a>
  );
}

export function GoldValuationSummary({
  valuation,
  today,
}: {
  valuation: GoldValuation;
  today: string;
}) {
  return (
    <section aria-labelledby="gold-valuation-title">
      <h2 id="gold-valuation-title">Ringkasan valuasi</h2>
      <dl className="cash-impacts">
        <div>
          <dt>Estimasi buyback</dt>
          <dd>
            {valuation.totalEstimate === null ? (
              <span>
                {goldEstimateUnavailable(valuation)
                  ? "Tidak tersedia"
                  : "Belum ada harga"}
              </span>
            ) : (
              <Nominal value={valuation.totalEstimate} />
            )}
            <span>
              <GoldWeight units={valuation.totalWeightUnits} /> ·{" "}
              {valuation.coverage === "empty"
                ? "Belum ada emas"
                : `${valuation.pricedBrandCount} dari ${valuation.heldBrandCount} merek tercakup`}
            </span>
          </dd>
        </div>
        <div>
          <dt>Modal tersisa</dt>
          <dd>
            {valuation.totalCostBasis === null ? (
              valuation.totalCostBasisUnavailable ? (
                <span>Tidak tersedia</span>
              ) : (
                <>
                  <span>Belum diketahui</span>
                  <MissingCostLink />
                </>
              )
            ) : (
              <Nominal value={valuation.totalCostBasis} />
            )}
          </dd>
        </div>
        <div>
          <dt>Rata-rata beli</dt>
          <dd>
            {valuation.totalAverageCostPerGram === null ? (
              <span>
                {valuation.totalAverageCostUnavailable
                  ? "Tidak tersedia"
                  : "Belum diketahui"}
              </span>
            ) : (
              <>
                <Nominal value={valuation.totalAverageCostPerGram} />
                <span>/gram</span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>Potensi laba/rugi</dt>
          <dd>
            {valuation.totalPotential === null ? (
              <span>
                {valuation.totalCostBasisUnavailable ||
                goldEstimateUnavailable(valuation)
                  ? "Tidak tersedia"
                  : "Belum diketahui"}
              </span>
            ) : (
              <GainResult
                value={valuation.totalPotential}
                percent={valuation.totalPotentialPercent}
              />
            )}
          </dd>
        </div>
        <div>
          <dt>Laba/rugi terealisasi</dt>
          <dd>
            <GainResult
              value={valuation.totalRealizedGain}
              unavailable={valuation.totalRealizedGainUnavailable}
            />
          </dd>
        </div>
      </dl>
      <p>
        Estimasi memakai harga buyback pecahan 1 gram. Nilai yang diterima bisa
        berbeda menurut pecahan dan biaya. Estimasi emas tidak menambah saldo
        kas.
      </p>
      <GoldEstimateNote valuation={valuation} today={today} />
    </section>
  );
}

function brandDetail(row: GoldBrandValuation) {
  const hasWeight = row.weightUnits > 0;
  return (
    <div key={row.brand} className="account-preview">
      <h3>{row.brand}</h3>
      <dl className="cash-impacts">
        <div>
          <dt>Berat</dt>
          <dd>
            <GoldWeight units={row.weightUnits} />
          </dd>
        </div>
        <div>
          <dt>Estimasi buyback</dt>
          <dd>
            {row.estimate !== null ? (
              <Nominal value={row.estimate} />
            ) : (
              <span>
                {!hasWeight
                  ? "Tidak ada saldo"
                  : row.estimateUnavailable
                    ? "Tidak tersedia"
                    : "Belum ada harga"}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Modal tersisa</dt>
          <dd>
            {row.costBasis === null ? (
              <span>
                {row.costBasisUnavailable
                  ? "Tidak tersedia"
                  : "Belum diketahui"}
              </span>
            ) : (
              <Nominal value={row.costBasis} />
            )}
          </dd>
        </div>
        <div>
          <dt>Rata-rata beli</dt>
          <dd>
            {row.averageCostPerGram === null ? (
              <span>
                {!hasWeight
                  ? "Tidak ada saldo"
                  : row.averageCostUnavailable
                    ? "Tidak tersedia"
                    : "Belum diketahui"}
              </span>
            ) : (
              <>
                <Nominal value={row.averageCostPerGram} />
                <span>/gram</span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>Potensi laba/rugi</dt>
          <dd>
            {hasWeight ? (
              <GainResult
                value={row.potential}
                percent={row.potentialPercent}
                unavailable={
                  row.costBasisUnavailable || row.estimateUnavailable
                }
              />
            ) : (
              <span>Tidak ada saldo</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Laba/rugi terealisasi</dt>
          <dd>
            <GainResult
              value={row.realizedGain}
              unavailable={row.realizedGainUnavailable}
            />
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function GoldBrandDetails({ valuation }: { valuation: GoldValuation }) {
  return (
    <section aria-labelledby="gold-brand-title">
      <h2 id="gold-brand-title">Valuasi per merek</h2>
      {[...valuation.byBrand.values()].map(brandDetail)}
    </section>
  );
}

function priceDate(price: GoldBrandValuation["price"], today: string) {
  if (!price) return null;
  if (price.publishedDate === today) return "Harga hari ini";
  return `Harga terakhir · ${historyDate(price.publishedDate)}`;
}

export function GoldPricePanel({
  valuation,
  today,
}: {
  valuation: GoldValuation;
  today: string;
}) {
  const { state: priceState, refreshStatus, refresh } = useGoldPrices();
  const heldBrands = [...valuation.byBrand.values()]
    .filter((row) => row.weightUnits > 0)
    .map((row) => row.brand);
  const [chosen, setChosen] = useState<string | null>(null);
  const selectedBrand =
    chosen && heldBrands.includes(chosen) ? chosen : heldBrands[0];
  const selected = selectedBrand
    ? valuation.byBrand.get(selectedBrand)
    : undefined;
  const price = selected?.price;
  const busy = refreshStatus === "refreshing";

  return (
    <section className="panel cash-editor" aria-labelledby="gold-price-title">
      <h2 id="gold-price-title">Harga acuan per gram</h2>
      {priceState.status === "loading" && <p>Memuat harga acuan…</p>}
      {priceState.status === "error" && (
        <p>Harga acuan belum dapat dimuat. Data tersimpan tetap ditampilkan.</p>
      )}
      {heldBrands.length === 0 ? (
        <p>Tambahkan emas untuk melihat harga acuan.</p>
      ) : (
        <>
          <div className="account-field">
            <label htmlFor="gold-price-brand">Merek harga acuan</label>
            <select
              id="gold-price-brand"
              className="control"
              value={selectedBrand}
              onChange={(event) => setChosen(event.target.value)}
            >
              {heldBrands.map((brand) => (
                <option key={brand}>{brand}</option>
              ))}
            </select>
          </div>
          {price ? (
            <>
              <p>
                Jual penyedia <Nominal value={price.sellPerGram} />
              </p>
              <p>
                Buyback <Nominal value={price.buybackPerGram} />
              </p>
              <p>
                Sumber {price.source} ·{" "}
                <time dateTime={price.publishedDate}>
                  {historyDate(price.publishedDate)}
                </time>
              </p>
              <p>
                {price.kind === "manual" ? (
                  <strong>Manual</strong>
                ) : (
                  <strong>Otomatis</strong>
                )}
                {priceDate(price, today) && ` · ${priceDate(price, today)}`}
              </p>
              {selected?.priceStale && (
                <p>
                  Harga kedaluwarsa; publikasi terakhir lebih dari tiga hari.
                </p>
              )}
            </>
          ) : (
            <p>Belum ada harga. Isi harga manual sementara.</p>
          )}
          {refreshStatus === "offline" && (
            <p>Offline. Menampilkan harga tersimpan.</p>
          )}
          {refreshStatus === "failed" && <p>Belum bisa memperbarui harga.</p>}
          {refreshStatus === "refreshing" && <p>Memperbarui harga…</p>}
          <div className="account-actions">
            <button
              className="control"
              type="button"
              disabled={busy}
              onClick={() => void refresh()}
            >
              {busy ? "Memperbarui…" : "Perbarui"}
            </button>
            <a className="text-link" href="#gold-manual-prices">
              Atur harga manual
            </a>
          </div>
        </>
      )}
    </section>
  );
}
