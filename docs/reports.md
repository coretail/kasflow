# Selector laporan dan gerbang Fase 4

Status: PR-17 (`feat/report-selectors`) sudah merged ke `main`. UI Beranda pada PR-18 (`feat/dashboard`) siap direview. Fase 4 belum ditutup sampai kedua PR merged dan seluruh bukti wajib tersedia.

## Implementasi

- `src/reports/report.ts` mengekspor `reportSummary(profile, period, today)` sebagai selector murni. Masukan berupa snapshot profil, periode terpilih, dan tanggal hari ini; tidak ada penulisan Dexie, perubahan skema, atau pemanggilan jam perangkat.
- Hasil dipisahkan menjadi `today` (saldo aktual, kewajiban aktif, saldo setelah kewajiban) dan `period` (arus kas, titik grafik, tagihan, kategori, serta navigasi periode sebelumnya/berikutnya/kini).
- `reportPeriod`, `moveReportPeriod`, `periodCashFlow`, `cashFlowBuckets`, `actualBalances`, `summarizeLiability`, `summarizeBills`, dan `balanceAfterLiabilities` dipakai ulang agar batas periode, alokasi pembayaran, dan arus kas tidak dihitung dengan rumus ganda.
- Mingguan memakai titik harian Senin–Minggu, bulanan memakai titik harian, dan tahunan memakai 12 titik bulanan. Batas periode inklusif; titik tanpa transaksi bernilai nol.
- Saldo awal dan pokok transfer tidak masuk arus gabungan. Biaya transfer masuk `expense` dan `transferFees` satu kali, lalu dikelompokkan ke kategori sistem Biaya admin. Pinjaman cair dan pembayaran kewajiban masuk pembiayaan sesuai tanggal kas; pencatatan utang lama/PayLater tanpa arus kas tidak menambah pembiayaan. Beli/jual emas masuk investasi; saldo awal, harga manual, dan valuasi emas tidak memengaruhi kas.
- Kategori belanja tunai dan biaya transfer digabung per kategori, termasuk kategori yang sudah diarsipkan. Urutan menurun, persentase dua desimal dihitung dengan BigInt, dan total kategori sama dengan `expense`.
- Tagihan periode menjumlah jadwal berdasarkan tanggal jatuh tempo, termasuk cicilan yang sudah lunas. Sisa periode memakai alokasi pembayaran yang tersedia. Utang tanpa tempo tetap masuk kewajiban aktif, tetapi tidak masuk tagihan periode.
- Semua angka memakai cutoff `today`: transaksi dan pembayaran setelah hari ini diabaikan pada saldo, arus kas, buckets, kategori, dan alokasi kewajiban. Jadwal tagihan mendatang dari kewajiban yang sudah tercatat tetap tampil pada periode mendatang.
- Agregasi kewajiban membangun indeks `liabilityId`/`transactionId` satu kali lalu memakai mesin alokasi domain yang sama, sehingga setiap kewajiban tidak memindai ulang seluruh transaksi, pembayaran, dan cicilan.
- Overflow per bagian diisolasi: nilai yang gagal menjadi `null` dan ditandai pada `overflow`, sedangkan angka lain yang valid tetap tersedia. Kewajiban aktif, nominal tagihan periode, dan sisa tagihan periode memakai flag terpisah (`activeObligations`, `billsScheduled`, `billsRemaining`); `bills` bernilai benar bila salah satu agregat tagihan gagal. Aritmetika uang memakai BigInt sampai nilai akhir berada di batas aman.

## Kontrak hasil

```ts
reportSummary(profile, period, today) => {
  today: { date, actualBalance, activeObligations, balanceAfterObligations },
  period: {
    period,
    navigation: { previous, next, current },
    cashFlow: {
      income, expense, financingIn, financingOut,
      investmentIn, investmentOut, transferFees,
      inflow, outflow, net
    } | null,
    buckets: Array<{ date, ...cashFlow }> | null,
    bills: { scheduled: number | null, remaining: number | null } | null,
    categories: Array<{
      categoryId, name, archived, amount, percent
    }> | null
  },
  overflow: { ... }
}
```

`percent` bernilai `null` bila total belanja nol. `null` pada angka lain menandai bagian yang melewati batas aman dan ditandai `overflow`; UI PR-18 menampilkan pesan tidak tersedia, bukan nol palsu.

## Fixture dan bukti pengujian

- `src/reports/fixtures/report-profile.ts` menyediakan profil rekonsiliasi sintetis (Rp2.000.000 awal, gaji Rp5.000.000, belanja Rp500.000, PayLater Rp1.200.000, pembayaran Rp400.000), helper transaksi/kewajiban, dan `reportProfile()` yang dapat dipakai ulang PR-18.
- `src/reports/fixtures/report-scale.ts` menyediakan profil sintetis 10.000 transaksi dan 1.000 kewajiban untuk regression test serta benchmark.
- `src/reports/report.test.ts` memeriksa:
  - rekonsiliasi spec: saldo aktual Rp6.100.000, kewajiban Rp800.000, saldo setelah kewajiban Rp5.300.000, arus bersih +Rp4.100.000;
  - cutoff `today` 2026-12-04 dengan pembayaran Rp400.000 tertanggal 2026-12-05: saldo aktual Rp6.500.000, kewajiban aktif Rp1.200.000, saldo setelah kewajiban Rp5.300.000, sisa tagihan Desember Rp400.000;
  - AC09: pembayaran Rp400.000 pada Desember 2026 untuk jadwal Januari 2027; pembiayaan keluar Desember, jadwal Januari Rp400.000, sisa Rp0, dan saldo aktual tetap saat periode berpindah;
  - titik harian/bulanan, Februari kabisat, minggu lintas tahun, periode kosong/mendatang, pembayaran sebagian dan koreksinya;
  - biaya transfer tepat sekali, kategori arsip, jual/beli emas, serta utang lama/PayLater tanpa arus baru;
  - isolasi overflow dan rekonsiliasi seluruh riwayat dengan saldo per rekening;
  - overflow nominal tagihan periode tidak menghilangkan kewajiban aktif dan saldo setelah kewajiban yang valid;
  - overflow kewajiban aktif tidak menghilangkan nominal/sisa tagihan periode yang valid;
  - pergantian periode dengan dan tanpa overflow mempertahankan seluruh nilai `today` yang valid.
- `src/reports/report.scale.test.ts` memastikan agregasi 10.000 transaksi dan 1.000 kewajiban menghasilkan angka yang sama dan selesai di bawah 1 detik; test yang sama memastikan `nextBillSummary` memakai satu ledger dan selesai di bawah 1 detik.
- `src/reports/next-bill.test.ts` memeriksa cutoff `today` 2026-12-04 pada fixture PR-17 (kewajiban aktif Rp1.200.000, tagihan berikutnya Rp400.000 jatuh tempo 5 Desember 2026, bukan 5 Januari 2027), pengabaian kewajiban yang tercatat setelah hari ini, jadwal mendatang yang tetap tampil, prioritas tunggakan/tempo terdekat, dan fallback utang tanpa tempo.
- `src/reports/DashboardPage.test.tsx` memeriksa cutoff yang sama lewat UI Beranda.
- `scripts/report-benchmark.ts` mengukur 30 pengulangan setelah 3 pemanasan; jalankan dengan `npx jiti scripts/report-benchmark.ts`.
- `scripts/next-bill-benchmark.ts` membandingkan perhitungan Tagihan berikutnya sebelum (indeks per kewajiban) dan sesudah (satu ledger + `asOf: today`) pada 10.000 transaksi dan 1.000 kewajiban, 30 pengulangan setelah 3 pemanasan; jalankan dengan `npx jiti scripts/next-bill-benchmark.ts`.

## Beranda dan laporan (PR-18)

- `src/reports/DashboardPage.tsx` merender Beranda dari `reportSummary` tanpa menghitung ulang saldo, arus kas, tagihan, atau kategori di JSX. `src/reports/dashboard.ts` hanya memformat label periode, persentase, dan sumbu grafik.
- Ringkasan di atas kontrol periode: saldo aktual, kewajiban aktif, saldo setelah kewajiban berlabel `simulasi`, total gram emas dengan estimasi buyback terpisah dari kas, dan tagihan berikutnya.
- Tagihan berikutnya memakai `nextBillSummary` (tunggakan lewat tempo lebih dahulu, lalu jatuh tempo terdekat, utang tanpa tempo, atau keadaan kosong) dengan tautan ke `/tagihan`; detail menautkan ke `/tagihan/:id`.
- `nextBillSummary` membangun `liabilityLedger` satu kali dan memakai `summarizeLiabilityFromLedger`/`allocatePaymentsFromLedger` dengan `asOf: today`, sehingga kewajiban dan pembayaran setelah hari ini diabaikan tanpa membuang jadwal mendatang dari kewajiban yang sudah tercatat. Hasilnya konsisten dengan cutoff `reportSummary`.
- Emas memakai `useGoldValuation`, `GoldWeight`, dan `GoldEstimateNote` dari modul emas bersama: total gram tetap tampil saat valuasi gagal, cakupan parsial dan merek belum tercakup disebutkan, harga kosong dibedakan dari estimasi tidak tersedia, serta tanggal/rentang dan peringatan harga lama diwarisi dari komponen bersama. Tautan mengarah ke `/emas`.
- Periode Mingguan, Bulanan (default), Tahunan, Sebelumnya, Berikutnya, dan Kini memakai `reportPeriod`/`moveReportPeriod` dan `useJakartaToday`, sehingga pergantian hari Jakarta dan aplikasi aktif kembali mengikuti periode terkini. Navigasi periode hanya mengubah laporan; saldo, kewajiban, emas, tagihan terdekat, dan maksimal lima peristiwa terbaru sesuai urutan Riwayat tidak berubah.
- Laporan menampilkan uang masuk, uang keluar, arus bersih bertanda, pendapatan, belanja, pembiayaan masuk/keluar, investasi emas masuk/keluar, tagihan periode, sisa tagihan periode, serta kategori terbesar dahulu dengan nominal dan persentase. Teks “Belanja termasuk biaya transfer. Pembayaran tagihan ada di pembiayaan.” selalu tampil. Periode tanpa arus atau belanja menampilkan keadaan kosong.
- Grafik Recharts memakai batang berpasangan, sumbu nilai dari nol, legenda bersimbol berbeda, tooltip untuk sentuh/fokus keyboard, serta tombol `Lihat tabel` dengan tanggal dan nilai lengkap. Semua titik periode dipertahankan termasuk interval nol; layar sempit hanya mengurangi label sumbu.
- Sumbu nilai memilih satuan Rupiah, ribu (`rb`), juta (`jt`), atau miliar (`M`) secara adaptif berdasarkan nilai maksimum seri. Nominal Rp10.000–Rp40.000 tampil sebagai `Rp10 rb`–`Rp40 rb`, bukan `Rp0 jt`, dan presisi dua desimal menjaga label tick tetap berbeda.
- Periode tahunan menampilkan label agregat bulanan seperti “Desember 2026” pada tooltip, tabel (kolom `Bulan`), dan judul/deskripsi aksesibel grafik; periode mingguan dan bulanan tetap memakai tanggal lengkap seperti “5 Desember 2026”.
- Navigasi Sebelumnya/Berikutnya yang kembali ke periode berjalan memulihkan `following: true`, sehingga pergantian hari, minggu, bulan, atau tahun Jakarta tetap otomatis (termasuk saat aplikasi kembali aktif). Periode historis atau mendatang yang dipilih sengaja tetap dipertahankan.
- Mode privat menyembunyikan nominal, gram, persentase, grafik, tabel, tooltip, dan nama aksesibel (`Nominal disembunyikan`, `Berat disembunyikan`, `Persentase disembunyikan`). Tidak ada backup, restore, atau service worker di PR ini.
- Bukti tangkapan layar sintetis: `docs/review/dashboard/dashboard-desktop.png` dan `docs/review/dashboard/dashboard-phone.png` (dihasilkan oleh `e2e/dashboard.spec.ts` dengan `KASFLOW_CAPTURE_DASHBOARD_REVIEW=1`).

### Rekonsiliasi gerbang Fase 4

- FIxture `reportProfile()` (Rp2.000.000 awal, gaji Rp5.000.000, belanja Rp500.000, PayLater Rp1.200.000, pembayaran Rp400.000, saldo awal emas ANTAM 1,1000 g dengan harga 15 Desember 2026 suku buyback Rp2.204.000) dirender di Beranda: saldo aktual Rp6.100.000, kewajiban aktif Rp800.000, saldo setelah kewajiban simulasi Rp5.300.000, uang masuk Rp5.000.000, uang keluar Rp900.000, arus kas bersih +Rp4.100.000, pendapatan Rp5.000.000, belanja Rp500.000, pembiayaan keluar Rp400.000, investasi Rp0, tagihan periode Rp400.000, sisa Rp0, kategori Makanan & minuman Rp500.000 (100%), estimasi emas Rp2.424.400. Ini dicocokkan oleh `src/reports/DashboardPage.test.tsx` dan `e2e/dashboard.spec.ts` terhadap fixture PR-17 dan urutan Riwayat.
- AC09 diuji lewat UI (`e2e/dashboard.spec.ts`): pembayaran Rp400.000 tanggal 20 Desember 2026 untuk tagihan jatuh tempo 5 Januari 2027. Desember mencatat kas keluar Rp400.000 dan arus bersih -Rp400.000 dengan tagihan periode Rp0; Januari 2027 mencatat kas keluar Rp0 dan tagihan periode Rp400.000 dengan sisa Rp0; saldo aktual Rp600.000, tagihan berikutnya, dan data hari ini tidak berubah saat pindah periode lalu kembali ke Kini.
- AC14 diuji lewat `e2e/dashboard.spec.ts`: fokus keyboard pada grafik dan tooltip, tombol tabel, tombol periode, mode privat, dua tema, label aksesibel, serta viewport 320/390/768/1440 px tanpa halaman melebar. Pada 320/390 px diuji juga interaksi aktual keyboard, fokus, tooltip sentuh, tabel, navigasi periode, dan audit kebocoran nilai pada teks maupun atribut aksesibel saat mode privat. Pergantian sumber harga emas manual ke otomatis dan data parsial diuji tanpa mengubah saldo kas.
- `src/reports/dashboard.test.ts` memeriksa format label periode mingguan lintas tahun, bulanan, tahunan, label agregat tahunan, satuan sumbu adaptif Rupiah/ribu/juta/miliar, label tick unik, persentase, dan sumbu ringkas.
- `src/reports/DashboardPage.test.tsx` memeriksa rekonsiliasi angka, AC09, loading tanpa nol palsu, galat dengan pemulihan, onboarding, pergantian sumber emas dan cakupan parsial, mode privat, isolasi overflow saldo, label bulan-tahun pada tabel tahunan, serta pemulihan `following` setelah kembali ke periode berjalan.
- `e2e/dashboard.spec.ts` juga memeriksa sumbu kecil Rp10.000–Rp40.000, tooltip/tabel/label aksesibel tahunan, rollover Jakarta setelah kembali ke periode berjalan termasuk saat aplikasi aktif kembali, dan interaksi layar kecil.

## Benchmark agregasi kewajiban

Lingkungan: Windows, Node 24, profil sintetis 10.000 transaksi dan 1.000 kewajiban, 30 pengulangan setelah 3 pemanasan.

| Tahap | Median | p95 | Maksimum |
| --- | ---: | ---: | ---: |
| Sebelum indeks | 1.648,98 ms | 1.985,50 ms | 1.989,95 ms |
| Setelah indeks | 254,11 ms | 295,91 ms | 424,40 ms |
| Setelah isolasi overflow P3 | 237,37 ms | 319,30 ms | 345,86 ms |

Target spec p95 ganti periode ≤1 detik terpenuhi. Benchmark ini dijalankan di desktop, bukan verifikasi perangkat Android.

### Benchmark Tagihan berikutnya

Lingkungan dan fixture sama: Windows, Node 24.19.0, 10.000 transaksi, 1.000 kewajiban, 3 pemanasan, 30 pengulangan.

| Tahap | Median | p95 | Maksimum |
| --- | ---: | ---: | ---: |
| Sebelum: `summarizeLiability` per kewajiban (indeks dibangun ulang, tanpa cutoff) | 1.815,30 ms | 1.894,18 ms | 1.965,04 ms |
| Sesudah: `nextBillSummary` (satu `liabilityLedger`, `asOf: today`) | 6,04 ms | 14,30 ms | 16,23 ms |

Angka sesudah mengukur perhitungan Tagihan berikutnya saja, terpisah dari `reportSummary`. Hasil kedua jalur konsisten untuk fixture skala (tidak ada tagihan aktif).

## Bukti yang masih tertunda

| Bukti | Status |
| --- | --- |
| UI Beranda, grafik berpasangan, tabel aksesibel, tagihan terdekat, transaksi terbaru, dan mode privasi | Tersedia di PR-18 (`feat/dashboard`), menunggu review dan merge |
| Perbandingan angka UI dengan fixture dan AC14 | Tersedia di PR-18 (unit, integrasi, Playwright lokal) |
| Uji keyboard dan pembaca layar pada perangkat Android nyata (TalkBack) | Tertunda, Fase 6 |
| Uji manual Chrome Android, Edge, dan Safari nyata | Tertunda, Fase 6 |
| Pengujian PWA/service worker, backup, dan restore | Belum dimulai (di luar PR-18) |
| Fase 4 selesai | Belum; menunggu kedua PR merged dan seluruh bukti wajib tersedia |
