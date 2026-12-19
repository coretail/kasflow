# KasFlow — Rencana implementasi per fase dan PR

Status per 16 Desember 2026. Fase 0 ([#1](https://github.com/coretail/kasflow/pull/1) dan [#2](https://github.com/coretail/kasflow/pull/2)), Fase 1 ([#3](https://github.com/coretail/kasflow/pull/3), [#4](https://github.com/coretail/kasflow/pull/4), [#5](https://github.com/coretail/kasflow/pull/5), dan perbaikan review [#6](https://github.com/coretail/kasflow/pull/6)), Fase 2 ([#7](https://github.com/coretail/kasflow/pull/7), [#8](https://github.com/coretail/kasflow/pull/8), [#9](https://github.com/coretail/kasflow/pull/9), [#10](https://github.com/coretail/kasflow/pull/10), dan perbaikan review [#11](https://github.com/coretail/kasflow/pull/11)), serta Fase 3A ([#12](https://github.com/coretail/kasflow/pull/12), [#13](https://github.com/coretail/kasflow/pull/13), dan [#14](https://github.com/coretail/kasflow/pull/14)) sudah masuk `main`, beserta PR perbaikan review [#15](https://github.com/coretail/kasflow/pull/15), [#16](https://github.com/coretail/kasflow/pull/16), dan [#17](https://github.com/coretail/kasflow/pull/17). PR P3 yang memuat penguatan tes rekonsiliasi dan pembaruan dokumen ini belum ter-merge pada saat catatan ini ditulis. Nomor PR dalam tabel adalah ID rencana, nomor aktual mengikuti GitHub.

Acuan perilaku ada di [spec.md](spec.md) dan acuan tampilan di [DESIGN.md](DESIGN.md). Usulan awal menggunakan GitHub private dengan nama kasflow, npm, GitHub Actions dan hosting statis HTTPS dengan layanan terjadwal untuk harga publik. Nama pemilik, visibilitas, URL produksi dan provider ditetapkan saat eksekusi. Rilis MVP selesai pada Fase 7 dengan 25 PR. Tiga PR berikutnya opsional.

## Aturan pengerjaan

1. Kerjakan PR berurutan dari main terbaru. Periksa perubahan lokal, sinkronkan main dengan fast-forward dan buat branch sesuai tabel. Gunakan satu tujuan per PR, termasuk tes dan dokumentasi terkait.
2. Jalankan pemeriksaan lokal yang sudah tersedia. Cantumkan kebutuhan dan AC terkait, langkah reproduksi, hasil tes, screenshot HP dan desktop untuk perubahan UI, dampak data, dan cara rollback di deskripsi PR. Hanya gunakan data sintetis.
3. Push branch dan buka PR ke main. Perbaiki CI yang gagal di branch itu. Setelah CI hijau, hentikan pekerjaan dan minta pemilik melakukan merge. Verifikasi merge dan perbarui main sebelum memulai PR berikutnya. CI hijau saja belum menutup uji manual.
4. Tandai fase selesai hanya bila seluruh PR fase sudah masuk main dan bukti uji fase tersedia. Catat pemeriksaan yang terblokir secara eksplisit. Jangan menganggap target yang belum diuji sudah lulus.

## Fase 0 — Pembuatan repository dan alur kontribusi

### Langkah awal sebelum PR pertama

- [x] Pemeriksaan isi folder, file tersembunyi, status Git dan remote dilakukan; repo terhubung ke `https://github.com/coretail/kasflow`.
- [x] Git sudah diinisialisasi dan aturan `.gitignore` untuk artefak lokal, backup serta ekspor sudah ada pada commit init.
- [x] Commit `1febde7 init: kasflow project` dibuat langsung ke `main`; isinya mencakup dokumen dan seluruh isi PR-01, bukan hanya dokumen seperti rencana staging awal.
- [x] Repo GitHub dan branch remote `main` sudah ada. Langkah membuat repo kosong dan push awal tidak berlaku lagi. Pilihan visibilitas tetap keputusan pemilik.

Identitas commit, status `gh auth` dan akun tujuan dari checklist awal tidak diverifikasi untuk PR ini; tidak diperlukan untuk mengulang inisialisasi repo.

Langkah di atas berlaku untuk inisialisasi awal dan selesai atau tidak lagi berlaku bagi workspace ini. Bukti PR-01: check CI dan uji tautan rusak lulus pada PR #1 sebelum merge.

```powershell
git init -b main
# Buat dan periksa .gitignore sebelum staging.
git add -- .gitignore spec.md DESIGN.md PLANNING.md
git diff --cached
git commit -m "docs: establish KasFlow product and delivery baseline"
gh repo create kasflow --private --source=. --remote=origin --push
git remote -v
git ls-remote --heads origin main
git rev-parse HEAD
```

Blok ini merangkum langkah awal, jalankan satu kali. Cocokkan SHA lokal dan remote, pastikan cabang default main dan verifikasi visibilitas. Bila pembuatan remote berhasil tetapi push gagal, periksa origin lalu lanjutkan push tanpa membuat repo kedua. Hindari force push.

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-01 · chore/repo-workflow | Tambah README, panduan kontribusi, template PR, aturan penanganan data pribadi, workflow Actions read-only untuk cek Markdown, tautan lokal dan whitespace | Jalankan pemeriksaan yang sama secara lokal, pastikan workflow PR pertama berjalan dan gagal untuk tautan rusak dalam fixture |
| PR-02 · chore/vite-ci | Buat scaffold React Vite TS strict tanpa menimpa dokumen. Pin Node LTS yang kompatibel dan npm, commit lockfile. Siapkan ESLint, format, Vitest, Testing Library, Playwright smoke dan CI | Dari clone baru jalankan npm ci, format:check, lint, typecheck, test, build dan test:e2e pada hasil build. Verifikasi halaman awal tampil |

**Gerbang fase.** Setelah nama check tersedia, aktifkan aturan PR dan required checks pada main bila didukung akun. Jika tidak tersedia, dokumentasikan pemeriksaan manual sebelum merge. Jangan wajibkan persetujuan reviewer kedua pada repo solo. Catat URL repo dan perintah pengembangan di README.

## Fase 1 — Fondasi aplikasi dan penyimpanan

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-03 · feat/app-shell | Pasang Tailwind, Lucide, router, token warna, layout responsif, kontrol tema dan privasi bersama. Siapkan halaman kosong dan komponen nominal | Uji 320–1440 px, navigasi keyboard, fokus, preferensi setelah refresh dan nominal panjang |
| PR-04 · feat/local-database | Implementasikan skema Zod, Dexie versi 1, indeks, repository dan transaksi atomik, revision, ID operasi dan penanganan galat. Siapkan fixture sintetis dan pengujian IndexedDB | Uji buka ulang, rollback tulis, migrasi gagal, kuota penuh dan formulir kedaluwarsa di dua tab. AC15 |
| PR-05 · feat/money-calendar | Buat fungsi domain IDR, saldo, agregasi per jenis, kalender Jakarta dan pembagian cicilan. Jadikan contoh rekonsiliasi sebagai fixture bersama | Unit test batas integer, periode lintas tahun, akhir bulan dan tahun kabisat. AC01, AC03, AC07, AC09 pada lapisan domain |

**Gerbang fase.** UI dapat membaca data melalui repository, tes domain berjalan tanpa browser, dan kegagalan tulis tidak merusak data.

Review Fase 1 memverifikasi pembacaan melalui repository, rollback pada simulasi kuota dan migrasi gagal, serta AC01, AC03, AC07 dan AC09 di lapisan domain. Tes browser mencakup lebar 320–1440 px, keyboard, fokus, preferensi, dan konflik revisi IndexedDB antartab. Perbaikan tindak lanjut menyinkronkan preferensi antartab dan menyelaraskan validasi tahun database dengan kalender domain. Verifikasi lintas perangkat tetap dijadwalkan di Fase 6.

## Fase 2 — Rekening, kategori dan pencatatan harian

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-06 · feat/onboarding | F01. Buat alur profil kosong, tanggal mulai, rekening awal, tambah rekening, koreksi saldo dan arsip. Pasang kategori bawaan sekali. Saat mengarsipkan rekening, baca ulang rekening dan mutasi terkait, hitung saldo, lalu tulis arsip dalam satu transaksi IndexedDB. Pertahankan pemeriksaan revisi dan ID operasi | Refresh tidak menggandakan seed. Uji saldo nol, negatif, rekening aktif, arsip dan penolakan arsip ketika mutasi dari tab lain sudah mengubah saldo |
| PR-07 · feat/income-expense | F02. Form cepat, kelola kategori, tambah, ubah dan hapus transaksi, validasi tanggal, konfirmasi dampak dan pembaruan saldo | AC01, AC02, klik ganda, kategori arsip dan gagal simpan dengan input tetap ada |
| PR-08 · feat/transfers | F03. Simpan transfer sebagai satu transaksi. Terapkan dua sisi saldo dan biaya dalam perhitungan, edit dan hapus | AC03, biaya nol, akun sama ditolak, pembatalan memulihkan dua saldo |
| PR-09 · feat/history | F04. Daftar terurut, detail, pencarian, filter gabungan, reset dan pertahankan state saat kembali | Uji rentang inklusif, hasil kosong, transfer muncul sekali, riwayat kategori arsip pada AC13 |

**Gerbang fase.** Dari profil kosong, pengguna dapat mencatat, mencari, mengoreksi dan merekonsiliasi saldo dua rekening setelah browser dibuka ulang.

PR-06 s.d. PR-09 ter-merge sebagai [#7](https://github.com/coretail/kasflow/pull/7), [#8](https://github.com/coretail/kasflow/pull/8), [#9](https://github.com/coretail/kasflow/pull/9), dan [#10](https://github.com/coretail/kasflow/pull/10); perbaikan hasil review ter-merge sebagai [#11](https://github.com/coretail/kasflow/pull/11). Bukti otomatis mencakup onboarding dan saldo setelah reload, AC01 dan AC02 termasuk klik ganda, AC03 untuk transfer dan biaya, serta AC13 untuk kategori arsip yang tetap dapat dicari di riwayat. Fase 2 selesai per aturan 4: seluruh PR fase sudah masuk `main` dan bukti uji tersedia. Verifikasi perangkat nyata tetap dijadwalkan di Fase 6.

## Fase 3A — Utang dan PayLater

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-10 · feat/liabilities | F05. Form utang baru, utang lama dan PayLater. Simpan kontrak, jadwal dan pencairan terkait secara atomik. Tambah detail dan peristiwa di riwayat | AC04, AC07, tanpa tempo, tenor tidak valid dan pembatalan pencairan |
| PR-11 · feat/payments | F06. Implementasikan alokasi tertua, bayar sebagian, lunasi, edit dan hapus pembayaran, kunci struktur kontrak. Hubungkan repayment ke riwayat | AC05, AC06, AC10. Uji pembayaran lintas cicilan, perubahan tanggal dan nominal berlebih |
| PR-12 · feat/due-dates | F05–F06. Tab Aktif dan Lunas, urutan prioritas, status, progres, peringatan dan hitung ulang saat tab aktif | AC08 dengan jam terkontrol, pergantian hari Jakarta, tanpa tempo dan tidak ada peringatan setelah lunas |

**Gerbang fase.** Jalankan contoh rekonsiliasi spec melalui UI. Cocokkan saldo, jadwal, progres, sisa dan jumlah mutasi setelah koreksi.

PR-10, PR-11, dan PR-12 ter-merge sebagai [#12](https://github.com/coretail/kasflow/pull/12), [#13](https://github.com/coretail/kasflow/pull/13), dan [#14](https://github.com/coretail/kasflow/pull/14).

**Review P1.** [#15](https://github.com/coretail/kasflow/pull/15) menolak edit tagihan kedaluwarsa dari tab lain agar nominal terbaru tidak tertimpa draft lama. [#16](https://github.com/coretail/kasflow/pull/16) menolak edit pembayaran kedaluwarsa dan mengunci pelunasan pada seluruh sisa terbaru secara atomik, termasuk penolakan pelunasan sebagian dan konfirmasi pelunasan lama, dengan pemulihan ke sisa terbaru.

**Review P2.** [#17](https://github.com/coretail/kasflow/pull/17) mencegah autofocus tertunda mengambil alih input pengguna, menangani total utang tanpa tempo yang melewati batas aman tanpa pembulatan atau crash Beranda, memulihkan tab daftar yang benar untuk setiap alur navigasi (termasuk konsumsi satu kali permintaan tab agar browser Back tidak menerapkan ulang permintaan lama), dan membuat skenario tanggal deterministik terhadap tanggal komputer.

**Review P3.** Penguatan coverage rekonsiliasi setelah koreksi pembayaran, penghapusan, pelunasan, pembatalan pelunasan, dan reload. PR P3 yang memuat catatan ini belum ter-merge saat ditulis dan tidak dicatat sebagai merged di sini.

Hasil rekonsiliasi terverifikasi (fixture: saldo awal Rp2.000.000, gaji Rp5.000.000, belanja Rp500.000, PayLater Rp1.200.000 tenor 3; saldo setelah kewajiban selalu Rp5.300.000):

| Aksi                         | Saldo     | Sisa      | Mutasi | Payments |
| ---------------------------- | --------- | --------- | ------ | -------- |
| Bayar 400.000                | 6.100.000 | 800.000   | 3      | 1        |
| Edit jadi 350.000            | 6.150.000 | 850.000   | 3      | 1        |
| Hapus pembayaran             | 6.500.000 | 1.200.000 | 2      | 0        |
| Bayar 500.000                | 6.000.000 | 700.000   | 3      | 1        |
| Lunasi 700.000               | 5.300.000 | 0         | 4      | 2        |
| Batalkan pelunasan (hapus)   | 6.000.000 | 700.000   | 3      | 1        |
| Reload (database dibuka ulang) | 6.000.000 | 700.000   | 3      | 1        |

Pada setiap tahap terverifikasi pula: setiap payment terhubung tepat satu repayment yang valid tanpa transaksi ganda atau orphan payment; ID dan jadwal ketiga cicilan tetap konsisten; progres dan alokasi cicilan sesuai; arus kas periode dan jumlah peristiwa Riwayat sesuai; serta data identik setelah database dibuka ulang.

**Penilaian gerbang Fase 3A.** Terpenuhi: contoh rekonsiliasi spec dijalankan melalui UI dan dicocokkan pada lapisan data setelah setiap koreksi, dengan AC04, AC05, AC06, AC08 (Terjadwal, Segera, Hari ini, Lewat tempo, dan hilangnya peringatan setelah lunas), AC09 pada lapisan domain, serta AC10 untuk dua tab. Seluruh regresi P1 dan P2 di atas juga terverifikasi otomatis. Fase 3A selesai per aturan 4 karena PR-10 s.d. PR-12 sudah masuk `main` dan bukti uji fase tersedia.

**Tertunda dan terblokir.** Pengujian manual perangkat nyata (Chrome Android, TalkBack, Edge, dan Safari) masih tertunda dan dijadwalkan di Fase 6; emulasi viewport tidak menggantikannya. Tidak ada pemeriksaan gerbang Fase 3A yang terblokir.

## Fase 3B — Tabungan emas

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-13 · feat/gold-ledger | F10. Tambah migrasi Dexie untuk goldOpenings dengan modal awal opsional dan transaksi emas, validasi merek, konversi gram ke integer, pembulatan dan arus investasi. Periksa saldo kronologis per merek dalam transaksi tulis | AC16–AC18 bagian domain. Uji migrasi data lama, batas presisi, perubahan merek, transaksi mundur dan dua tab menjual saldo sama |
| PR-14 · feat/gold-ui | F10. Implementasikan /emas, pilihan merek, saldo awal dan modal opsional, input berat dan harga per gram, pratinjau, beli, jual, koreksi, filter dan mode privasi. Tambah pintasan dari Tambah | Uji AC16–AC17 lewat UI, input koma dan titik pada Android, merek Lainnya, kondisi kosong dan pembatalan hapus |
| PR-15 · feat/gold-price-service | F11. Validasi provider, buat job harian, adapter, penyimpanan riwayat publik dan /gold-prices.json. Implementasikan cache lokal, retry, input manual dan migrasi backup lama | AC21, AC22, AC24 bagian data. Gunakan jam terkontrol, fixture rusak dan parsial, cek asal tanggal, duplikasi, rahasia dan payload jaringan |
| PR-16 · feat/gold-valuation | F11–F12. Hitung modal rata-rata tertimbang, alokasi penjualan, estimasi dan laba/rugi per merek serta gabungan. Tambah panel harga, grafik 30 hari, tabel, status offline dan privasi | AC19–AC24. Uji pembulatan saat jual habis, perubahan transaksi lama, modal tak diketahui, pergantian sumber dan grafik tanpa data |

**Verifikasi sumber di PR-15.** Bandingkan [harga publik Galeri 24](https://galeri24.co.id/harga-emas) dengan [kandidat API pihak ketiga](https://emas.maulanar.my.id/docs). Pastikan izin pengambilan, penyimpanan dan publikasi ulang, biaya, kuota, tanggal sumber, gramasi 1 g, harga jual dan buyback ketiga merek. Catat hasil pengujian di preview dan alasan pemilihan. Jika belum ada sumber yang memenuhi syarat, lanjutkan pengujian dengan fixture dan input manual. Tandai integrasi otomatis belum lulus sampai ada sumber terverifikasi.

**Operasi layanan.** Siapkan lingkungan uji terpisah. Jalankan job pukul 10.00 WIB dengan retry bersyarat pukul 13.00 dan 16.00. Simpan kunci di server, validasi per merek sebelum publikasi atomik, pertahankan versi terakhir saat gagal. Pantau tanggal publikasi per merek, kegagalan dan kuota tanpa data pengguna. CI memakai fixture deterministik, uji provider asli dilakukan terpisah.

**Gerbang fase.** Bandingkan hasil job dengan sumber pada dua tanggal publikasi. Pastikan perubahan acuan tidak mengubah kas, gram atau biaya perolehan. Cocokkan saldo rekening dan gram per merek setelah edit, hapus dan refresh. Pastikan saldo awal emas tidak membuat mutasi kas.

## Fase 4 — Beranda dan laporan

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-17 · feat/report-selectors | F07. Buat agregasi mingguan, bulanan, tahunan, rincian pembiayaan dan investasi emas, tagihan periode, sisa saat ini dan kategori | AC09, hari tanpa data, lintas tahun dan persamaan saldo tanpa biaya ganda |
| PR-18 · feat/dashboard | F07, F09. Susun Beranda dengan tautan dan total gram serta estimasi F10–F12, termasuk cakupan parsial dan tanggal harga, navigasi periode, grafik Recharts, tabel alternatif, tagihan terdekat dan transaksi terbaru. Terapkan privasi ke seluruh halaman | Bandingkan angka UI dengan fixture. AC14 termasuk tooltip dan pembaca layar. Uji periode kosong dan mendatang |

**Gerbang fase.** Verifikasi laporan terhadap riwayat, termasuk pembayaran lebih awal, dan pastikan periode tidak mengubah saldo aktual.

Status Fase 4: PR-17 sudah merged ke `main`; PR-18 pada branch `feat/dashboard` menunggu review dan belum di-merge. Fase 4 belum ditandai selesai sampai PR-18 masuk `main` dan seluruh bukti wajib tersedia. Rekonsiliasi angka sintetis, hasil pengujian, dan bukti yang tertunda dicatat di [docs/reports.md](docs/reports.md).

## Fase 5 — Backup dan pemulihan

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-19 · feat/export | F08. Serializer JSON berversi, waktu ekspor, pengingat, peringatan privasi dan CSV hasil filter termasuk merek, gram dan harga per gram | AC13 dengan koma, kutip, baris baru, teks mirip formula dan karakter Indonesia. Periksa modal dan harga manual tercakup, cache publik dikecualikan |
| PR-20 · feat/restore | F08. Hubungkan restore ke onboarding dan pengaturan. Validasi referensi, versi, pratinjau, backup sebelum penggantian dan rollback atomik | AC11, AC15, AC18. Uji migrasi backup tanpa emas dan tolak saldo emas negatif. Uji AC23 dan bandingkan tiap store pribadi antardua profil. Uji pembatalan, ID ganda, versi asing, referensi putus dan perubahan tab lain |

**Gerbang fase.** Pindahkan data sintetis desktop ke Android dan kembali. Cocokkan seluruh saldo, kewajiban, jadwal, transaksi dan ID.

## Fase 6 — PWA dan pengujian lintas perangkat

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-21 · feat/pwa | F09. Manifest, ikon termasuk maskable, service worker, cache aset lokal dan fallback rute. Kecualikan /gold-prices.json dari fallback SPA dan precache. Siapkan preview HTTPS terpisah dengan data sintetis | Uji instalasi Chrome Android dan buka ulang rute detail saat mode pesawat. Pastikan aset grafik juga tersedia |
| PR-22 · feat/safe-update | F09. Status kesiapan, pembaruan atas persetujuan pengguna, koordinasi tab, penanganan upgrade database dan formulir kotor | AC12, AC15 dengan dua versi build pada origin preview yang sama. Data dan input aman, pemulihan teruji |
| PR-23 · test/cross-browser | Otomatiskan alur utama di Chromium, Firefox dan WebKit. Tambah pemeriksaan aksesibilitas, tema, keyboard dan viewport. Perbaiki temuan | Ulang AC01–AC24 sesuai lingkungan, termasuk beli dan jual emas offline. Uji manual Chrome Android, TalkBack, Edge dan Safari nyata. Catat yang belum tersedia |

**Gerbang fase.** Simpan bukti instalasi, offline, upgrade, kompatibilitas, dan daftar perangkat. Emulasi tidak menggantikan hasil uji perangkat nyata.

## Fase 7 — Kesiapan rilis dan deploy MVP

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-24 · perf/release-readiness | Benchmark build produksi dengan 10.000 transaksi, optimalkan indeks dan render bila perlu. Audit log, data contoh, file ekspor dan privasi. Tulis panduan pengguna | Catat p95 dari 30 pengulangan per aksi sesuai spec, ukur input rutin, lampirkan matriks AC dan hasil uji manual |
| PR-25 · chore/production-release | Konfirmasi provider HTTPS dan jadwal produksi F11, tetapkan origin stabil, konfigurasi build dist, fallback SPA, cache aset dan service worker, panduan deploy dan rollback | Verifikasi preview bersih, deep link, upgrade dan simulasi rollback. Pastikan tidak ada file lokal atau rahasia di artefak |

**Gerbang rilis.** Setelah merge dan keputusan publikasi pemilik, deploy commit yang telah diuji, catat SHA, URL dan tag versi. Repo private tidak menjamin situs private. Uji HTTPS, pemuatan ulang, instalasi, transaksi offline dan restore pada profil uji terpisah. Jangan mengubah origin pengguna tanpa jalur ekspor dan pemulihan.

### Rollback

- Jika sumber harga bermasalah, hentikan job, pulihkan berkas publik valid terakhir beserta tanggal aslinya dan pertahankan input manual. Verifikasi bahwa pencatatan offline dan riwayat kas tetap berfungsi.

- Sebelum migrasi, uji upgrade dari versi sebelumnya dengan backup sintetis dan siapkan build terakhir yang kompatibel.
- Jika ada regresi, hentikan promosi build. Kembalikan artefak terakhir hanya jika bisa membaca skema aktif. Verifikasi pembaruan service worker pada perangkat yang pernah mengakses versi bermasalah.
- Jika skema tidak kompatibel, pertahankan data lokal dan buat perbaikan maju dengan jalur ekspor. Jangan menghapus IndexedDB atau meminta pengguna membersihkan seluruh data situs. Uji restore di profil terpisah sebelum mengganti data.

## Fase 8 — Opsional setelah MVP, sinkronisasi cloud

Mulai hanya setelah kebutuhan sinkronisasi disetujui terpisah. Aplikasi lokal tetap berfungsi tanpa akun.

| PR dan branch | Implementasi | Bukti sebelum merge |
| --- | --- | --- |
| PR-26 · docs/sync-design | Putuskan model kepemilikan, konflik, hapus, antrean offline, pergantian akun, migrasi dan rollback | Tinjau skenario dua akun, dua perangkat dan data lokal yang sudah ada |
| PR-27 · feat/cloud-foundation | Siapkan Supabase staging, Auth, migrasi PostgreSQL, RLS dan konfigurasi terpisah di balik flag nonaktif | Uji isolasi baca dan tulis antar pengguna, sesi berakhir dan logout. Tidak ada kunci istimewa di klien |
| PR-28 · feat/offline-sync | Implementasikan impor awal dengan persetujuan, antrean idempoten, rekonsiliasi konflik dan indikator sinkronisasi | Putus-sambung jaringan, konflik pembayaran, hapus lintas perangkat, retry dan rollback ke mode lokal tanpa kehilangan data |

**Gerbang fase.** Jangan aktifkan sinkronisasi secara umum sebelum isolasi akun, integritas saldo dan pemulihan lintas perangkat terverifikasi.
