import { useId, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type DotItemDotProps,
} from "recharts";
import { historyDate } from "../history/history";
import Nominal from "../Nominal";
import { usePreferences } from "../preferences/preferences";
import { useGoldPrices } from "./gold-price-context";
import { goldChartData, type GoldChartDatum } from "./gold-chart-data";
import type { GoldValuation } from "./valuation";

const shortDate = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const millions = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 1,
});

function shortLabel(date: string): string {
  return shortDate.format(new Date(`${date}T00:00:00.000Z`));
}

function axisRupiah(value: number): string {
  return `Rp${millions.format(value / 1_000_000)} jt`;
}

function chartDot(fill: string) {
  return function Dot({ cx, cy, value }: DotItemDotProps) {
    if (
      value === null ||
      value === undefined ||
      cx === undefined ||
      cy === undefined
    ) {
      return <g />;
    }
    return (
      <circle
        className="gold-chart-dot"
        cx={cx}
        cy={cy}
        r={3}
        fill={fill}
        stroke="var(--surface)"
        strokeWidth={1.5}
      />
    );
  };
}

interface TooltipEntry {
  payload?: GoldChartDatum;
}

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: readonly TooltipEntry[];
}) {
  const row = active ? payload?.[0]?.payload : undefined;
  if (!row) return null;
  return (
    <div className="gold-chart-tooltip">
      <strong>{historyDate(row.date)}</strong>
      {row.buybackPerGram !== null && (
        <p>
          Buyback <Nominal value={row.buybackPerGram} />
        </p>
      )}
      {row.sellPerGram !== null && (
        <p>
          Harga jual <Nominal value={row.sellPerGram} />
        </p>
      )}
    </div>
  );
}

export default function GoldPriceChart({
  valuation,
  today,
}: {
  valuation: GoldValuation;
  today: string;
}) {
  const { state } = useGoldPrices();
  const { hideAmounts } = usePreferences();
  const tableId = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);
  const brands = [...valuation.byBrand.values()]
    .filter((row) => row.weightUnits > 0)
    .map((row) => row.brand);
  const brand = chosen && brands.includes(chosen) ? chosen : brands[0];
  const points = state.status === "ready" ? state.snapshot.points : [];
  const series = brand
    ? goldChartData(points, brand, today)
    : goldChartData([], "", today);
  const inaccessible =
    brand &&
    `Grafik harga ${brand} ${historyDate(series.start)} sampai ${historyDate(series.end)}. ${series.pointCount} hari memiliki publikasi harga.`;

  return (
    <section className="panel cash-editor" aria-labelledby="gold-chart-title">
      <h2 id="gold-chart-title">Grafik harga 30 hari</h2>
      {brands.length === 0 ? (
        <p>Tambahkan emas untuk melihat riwayat harganya.</p>
      ) : (
        <>
          <div className="account-field">
            <label htmlFor="gold-chart-brand">Merek grafik</label>
            <select
              id="gold-chart-brand"
              className="control"
              value={brand}
              onChange={(event) => {
                setChosen(event.target.value);
                setShowTable(false);
              }}
            >
              {brands.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </div>
          {state.status === "loading" && (
            <p role="status">Memuat riwayat harga…</p>
          )}
          {state.status === "error" && (
            <p role="alert">
              Riwayat harga belum dapat dimuat. Data tersimpan tetap dipakai.
            </p>
          )}
          {hideAmounts ? (
            <p>Grafik dan tabel harga disembunyikan dalam mode privat.</p>
          ) : series.pointCount === 0 ? (
            <p>Belum ada riwayat harga 30 hari untuk {brand}.</p>
          ) : (
            <>
              {series.pointCount === 1 && (
                <p>Riwayat baru tersedia satu hari.</p>
              )}
              <div
                className="gold-chart"
                role="img"
                aria-label={inaccessible ?? undefined}
              >
                <ResponsiveContainer width="100%" height={240}>
                  <LineChart
                    data={series.data}
                    margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
                  >
                    <CartesianGrid
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={shortLabel}
                      minTickGap={24}
                      stroke="var(--muted)"
                    />
                    <YAxis
                      tickFormatter={axisRupiah}
                      width={74}
                      stroke="var(--muted)"
                    />
                    <Tooltip content={<ChartTooltip />} />
                    <Line
                      type="linear"
                      dataKey="buybackPerGram"
                      name="Buyback"
                      stroke="var(--action)"
                      strokeWidth={2}
                      connectNulls={false}
                      dot={chartDot("var(--action)")}
                      isAnimationActive={false}
                    />
                    <Line
                      type="linear"
                      dataKey="sellPerGram"
                      name="Harga jual"
                      stroke="var(--focus)"
                      strokeWidth={2}
                      strokeDasharray="6 4"
                      connectNulls={false}
                      dot={chartDot("var(--focus)")}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="gold-chart-key">
                Garis solid: buyback. Garis putus-putus: harga jual. Tanggal
                tanpa publikasi dibiarkan kosong.
              </p>
              <button
                className="control"
                type="button"
                aria-expanded={showTable}
                aria-controls={tableId}
                onClick={() => setShowTable((current) => !current)}
              >
                {showTable ? "Sembunyikan tabel" : "Lihat tabel"}
              </button>
              {showTable && (
                <div className="gold-price-table-wrap">
                  <table id={tableId} className="gold-price-table">
                    <caption>
                      Riwayat harga {brand} · {historyDate(series.start)} –{" "}
                      {historyDate(series.end)}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Tanggal</th>
                        <th scope="col">Harga jual</th>
                        <th scope="col">Buyback</th>
                      </tr>
                    </thead>
                    <tbody>
                      {series.data.map((row) => (
                        <tr key={row.date}>
                          <th scope="row">
                            <time dateTime={row.date}>
                              {historyDate(row.date)}
                            </time>
                          </th>
                          <td>
                            {row.sellPerGram === null ? (
                              "—"
                            ) : (
                              <Nominal value={row.sellPerGram} />
                            )}
                          </td>
                          <td>
                            {row.buybackPerGram === null ? (
                              "—"
                            ) : (
                              <Nominal value={row.buybackPerGram} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
