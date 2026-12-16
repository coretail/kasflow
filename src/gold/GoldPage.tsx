import { Link } from "react-router";
import { useProfile } from "../accounts/profile-context";
import PageTitle from "../PageTitle";
import { getGoldHoldings } from "./getGoldHoldings";
import { GoldWeight } from "./holdings";
import GoldOpenings from "./GoldOpenings";

export default function GoldPage() {
  const { state } = useProfile();
  const profile = state.status === "ready" ? state.profile : undefined;
  const holdings = profile?.settings ? getGoldHoldings(profile) : undefined;
  return (
    <>
      <PageTitle title="Tabungan emas" />
      <section className="panel cash-editor" aria-label="Kepemilikan emas">
        {state.status === "loading" ? (
          <p role="status">Memuat kepemilikan emas…</p>
        ) : state.status === "error" ? (
          <p>Kepemilikan emas belum dapat dimuat. Gunakan Coba lagi di atas.</p>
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
            {holdings.byBrand.size > 0 && (
              <>
                <h2>Per merek</h2>
                <dl className="cash-impacts">
                  {Array.from(holdings.byBrand.entries())
                    .sort(([a], [b]) => a.localeCompare(b, "id-ID"))
                    .map(([brand, units]) => (
                      <div key={brand}>
                        <dt>{brand}</dt>
                        <dd>
                          <GoldWeight units={units} />
                        </dd>
                      </div>
                    ))}
                </dl>
              </>
            )}
            <div className="account-actions">
              <Link className="primary-action" to="/emas/baru?aksi=beli">
                Beli emas
              </Link>
              <Link className="control" to="/emas/baru?aksi=jual">
                Jual emas
              </Link>
            </div>
            <GoldOpenings profile={profile} />
          </>
        ) : null}
      </section>
    </>
  );
}
