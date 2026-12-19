# Valuasi emas dan gerbang Fase 3B

Status: PR-16 diimplementasikan pada branch `feat/gold-valuation`. Gerbang Fase 3B **belum lengkap** karena bukti sumber harga nyata, perangkat nyata, dan restore penuh masih tertunda.

## Implementasi

- `src/domain/gold-valuation.ts` menghitung modal berjalan per merek dari saldo awal dan mutasi emas, mengalokasikan modal jual dengan pembulatan setengah ke atas sekali, dan menandai hasil yang tidak diketahui saat modal awal kosong. Overflow modal, rata-rata, dan laba/rugi terealisasi per merek/agregat diisolasi dengan BigInt: nilai yang gagal menjadi `Tidak tersedia` tanpa menghilangkan gram, estimasi, atau merek lain.
- `src/gold/valuation.ts` menggabungkan modal dengan acuan buyback otomatis/manual, menghitung estimasi per merek, potensi laba/rugi, persentase dua desimal, cakupan parsial/lengkap, rentang tanggal, serta status harga lama/kedaluwarsa. Ringkasan membedakan harga kosong, estimasi per merek gagal, dan overflow total; Beranda memakai pesan yang sama.
- `/emas` menampilkan ringkasan valuasi, rincian per merek, panel harga jual/buyback, status offline/gagal, aksi Perbarui, tautan harga manual dan Lengkapi modal awal. Beranda memakai selector yang sama sehingga estimasi buyback dan tanggalnya cocok dengan /emas.
- `src/gold/GoldPriceChart.tsx` menampilkan grafik 30 hari kalender Jakarta dengan Recharts `3.11.3`: garis solid buyback, garis putus-putus harga jual, celah untuk tanggal tanpa publikasi, keterangan satu titik, pemilih merek, tooltip tanggal, dan tabel aksesibel. Hanya titik publik yang dipakai; harga manual tidak masuk grafik.
- Mode privat menyembunyikan grafik, tabel, tooltip, gram, modal, harga, persentase, dan label aksesibel terkait.

## Perbaikan review P3

- Tabel harga memakai `white-space: nowrap` pada nominal dan `overflow-x: auto` pada wadah; halaman tidak melebar pada 320, 390, 768, dan 1440 px.
- E2E AC20 menjalankan jual 1 g, perubahan buyback ke Rp1.700.000/g, lalu membandingkan saldo kas dan transaksi sebelum/sesudah perubahan harga. E2E AC22 menjalankan cakupan parsial, harga manual, lalu harga otomatis tanggal sama yang menggantikan manual tanpa mengubah transaksi.
- Pesan ketersediaan membedakan harga kosong, estimasi per merek gagal, dan overflow total pada /emas dan Beranda.
- Overflow modal per merek dan agregat diisolasi; gram, estimasi merek lain, dan nilai valid tetap tampil. Nilai yang gagal ditandai `Tidak tersedia`, dan laba/rugi total tidak ditampilkan bila komponennya tidak lengkap.
- Overflow laba/rugi terealisasi per merek dan agregat juga diisolasi. Hasil yang melewati batas aman menjadi `Tidak tersedia`, sedangkan `Belum diketahui` tetap khusus untuk modal awal kosong. Saldo gram, kas, estimasi, modal, dan hasil lain yang valid tidak berubah.

## Rekonsiliasi AC16–AC24

| AC | Hasil fixture/otomatis | Bukti |
| --- | --- | --- |
| AC16 | Lulus: 1 g awal + beli 0,125 g + jual 0,025 g = 1,1 g; kas bersih turun Rp197.500; investasi keluar/masuk benar | `src/gold/valuation.integration.test.ts`, `src/gold/ledger.test.ts`, `e2e/gold-transactions.spec.ts` |
| AC17 | Lulus: jual tanpa saldo, hapus beli yang sudah dijual, penjualan mundur, dan dua tab ditolak | `src/gold/corrections.test.ts`, `src/gold/ledger.test.ts` |
| AC18 | Presisi domain lulus: 0,0001 g × Rp2.005.000/g = Rp201; 0,00001 g ditolak | `src/domain/gold.test.ts`, `src/gold/valuation.test.ts`; restore penuh dijadwalkan Fase 5 |
| AC19 | Lulus: modal Rp9.000.000, rata-rata Rp1.800.000/g, estimasi Rp11.020.000, potensi +Rp2.020.000 (+22,44%) | `src/domain/gold-valuation.test.ts`, `src/gold/valuation.test.ts`, `e2e/gold-valuation.spec.ts` |
| AC20 | Lulus: jual 1 g menghasilkan laba terealisasi Rp300.000; buyback Rp1.700.000/g menghasilkan rugi potensial Rp400.000 tanpa mengubah kas. E2E menjalankan penjualan, perubahan harga, dan membandingkan saldo kas serta transaksi | `src/domain/gold-valuation.test.ts`, `src/gold/valuation.test.ts`, `e2e/gold-valuation.spec.ts` |
| AC21 | Lulus pada fixture/cache: satu titik per merek/tanggal, harga valid dipertahankan, kedaluwarsa >3 hari ditandai | `src/gold/price-job.test.ts`, `src/data/gold-price-cache.test.ts`, `src/gold/valuation.test.ts` |
| AC22 | Lulus: cakupan parsial 1 dari 2 merek, harga manual melengkapi total, harga otomatis tanggal sama menggantikan manual tanpa mengubah transaksi. E2E membandingkan transaksi sebelum/sesudah dan memeriksa prioritas acuan | `src/gold/valuation.test.ts`, `e2e/gold-valuation.spec.ts` |
| AC23 | Lulus domain/fixture: saldo awal tanpa modal dijual habis lalu beli kembali; hasil lama tidak diketahui, basis baru diketahui | `src/domain/gold-valuation.test.ts`, `src/gold/valuation.test.ts`; restore penuh dijadwalkan Fase 5 |
| AC24 | Lulus fixture/UI: profil tanpa cache menampilkan gram tanpa estimasi palsu; grafik kosong, permintaan publik tanpa data pribadi, mode privat menyembunyikan grafik/tabel | `src/gold/valuation.test.ts`, `src/gold/GoldPriceChart.test.tsx`, `src/pages.test.tsx` |

## Bukti visual dan lingkungan

- Tangkapan layar sintetis: `docs/review/gold-valuation/valuation-desktop.png` (1440 px) dan `valuation-phone.png` (390 px).
- E2E `e2e/gold-valuation.spec.ts` memeriksa 390 px, 320/768/1440 px, keyboard tabel, status offline, privasi, dan rentang grafik. Nominal tabel diuji `white-space: nowrap` dengan container `overflow-x: auto`; halaman tidak melebar pada semua viewport. Data harga memakai fixture sintetis melalui route `/gold-prices.json`; sumber nyata tidak dipanggil.
- Regresi Fase 3A dijalankan lewat suite unit/integrasi dan E2E yang ada.

## Bukti yang masih tertunda

| Bukti | Status |
| --- | --- |
| Perbandingan job preview dengan sumber asli pada dua tanggal publikasi berbeda | Tertunda. Belum ada sumber dengan izin penggunaan/publikasi ulang terverifikasi dan belum ada URL preview publik, sesuai `docs/gold-price-source.md`. |
| Integrasi otomatis produksi dan scheduler host | Tertunda ke Fase 7. Aplikasi/CI tetap memakai fixture dan harga manual. |
| Pengujian manual perangkat nyata (Chrome Android, TalkBack, Edge, Safari) | Tertunda ke Fase 6. Emulasi viewport tidak menggantikan hasil perangkat nyata. |
| Restore penuh AC18 dan AC23 | Dijadwalkan Fase 5 bersama alur ekspor/restore. |

Gerbang Fase 3B baru boleh ditandai selesai setelah PR-13 sampai PR-16 masuk `main` dan seluruh bukti wajib di atas tersedia.
