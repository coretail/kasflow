import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { todayInJakarta } from "../domain/calendar";
import PageTitle from "../PageTitle";
import AccountForm from "./AccountForm";
import { startProfile } from "./accounts";
import { useProfile } from "./profile-context";

export default function OnboardingPage() {
  const { state, repo } = useProfile();
  const [today] = useState(() => todayInJakarta(new Date()));
  const navigate = useNavigate();

  if (state.status === "ready" && state.profile.settings)
    return <Navigate replace to="/" />;

  return (
    <>
      <PageTitle title="Mulai mencatat" />
      {state.status === "loading" && <p role="status">Membuka penyimpanan…</p>}
      {state.status === "ready" && (
        <div className="account-stack max-w-[560px]">
          <section className="panel" aria-labelledby="saldo-awal-title">
            <h2 id="saldo-awal-title">Mulai dari saldo awal</h2>
            <p>
              Data tersimpan di browser ini. Buat backup untuk pindah perangkat.
            </p>
            <AccountForm
              initial={{
                name: "Tunai",
                openingDate: today,
                openingBalance: "0",
              }}
              today={todayInJakarta(new Date())}
              dateLabel="Tanggal mulai pembukuan"
              submitLabel="Mulai mencatat"
              onSave={(draft, id) =>
                startProfile(repo, id, draft, todayInJakarta(new Date()))
              }
              onDone={() => void navigate("/", { replace: true })}
            />
          </section>
          <details className="panel">
            <summary className="account-summary">Pulihkan backup</summary>
            <p>
              Pemulihan backup belum tersedia. Simpan file backup untuk
              digunakan saat fitur ini siap.
            </p>
          </details>
          <Link className="text-link" to="/">
            Kembali ke Beranda
          </Link>
        </div>
      )}
    </>
  );
}
