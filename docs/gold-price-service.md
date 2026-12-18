# Layanan harga emas harian

Status: mekanisme layanan diuji tertutup dengan adapter fixture. Belum ada host produksi atau deployment yang terverifikasi; penjadwalan host dan rilis produksi tetap dijadwalkan pada Fase 7. Aplikasi, CI, dan tes tidak memanggil penyedia nyata dan tidak menyimpan kunci API.

## Penjadwalan

- Slot mengikuti jam Asia/Jakarta: 10.00 mengambil semua merek standar (ANTAM, UBS, Galeri 24). Slot 13.00 dan 16.00 hanya mengambil merek yang gagal atau belum memiliki publikasi bertanggal hari ini.
- Proses yang terlambat masuk ke slot terakhir yang sudah dimulai pada hari yang sama. Di luar jadwal, proses tidak memanggil sumber dan tidak menerbitkan berkas.
- Tanggal publikasi berasal dari sumber, bukan tanggal unduh. Tanggal di masa depan dan data tidak valid ditolak kontrak publik. Data valid yang lebih lama dari publikasi tersimpan diabaikan tanpa mengganti nilai terakhir.

## Penyimpanan dan publikasi

- Penyimpanan berkas memakai `gold-prices.json` sebagai berkas publik, `gold-prices.json.last-valid` sebagai cadangan, dan `gold-prices.json.lock` sebagai kunci eksklusif. Direktori keluaran dapat diatur saat host ditetapkan.
- Publikasi memvalidasi ulang berkas dengan kontrak C1, menulis berkas sementara di direktori yang sama, lalu mengganti berkas utama secara atomik. Kegagalan tulis mempertahankan berkas valid sebelumnya dan membersihkan sementara. Jika berkas utama rusak, pembaca memakai cadangan valid dan memulihkan berkas utama.
- Kunci eksklusif mencegah proses tumpang tindih menimpa hasil yang lebih baru. Proses duplikat yang mendapatkan kunci dilewati dengan status `skipped`.
- Lock memakai berkas `gold-prices.json.lock` berisi owner UUID, PID, `acquiredAt`, dan `expiresAt` dengan lease bawaan 30 menit. Lock kedaluwarsa dipulihkan melalui gate eksklusif `gold-prices.json.lock.recover` yang memeriksa ulang isi lock sebelum menghapus dan mengambil alih, sehingga dua proses yang mencoba recovery bersamaan hanya menghasilkan satu pemilik. Pelepasan lock dan publikasi memeriksa owner; proses lama tidak dapat menghapus lock baru atau menimpa berkas setelah kehilangan kepemilikan.
- Asumsi filesystem: direktori lokal atau filesystem bersama yang menjamin `writeFile` dengan flag `wx` eksklusif dan `rename` atomik dalam satu filesystem. Batasan: proses yang berhenti saat memegang gate recovery sangat singkat dapat menyisakan `.lock.recover` untuk dibersihkan operator setelah memastikan tidak ada proses aktif; proses aktif yang berjalan melebihi lease tanpa heartbeat dapat dianggap stale oleh proses lain, namun pemeriksaan owner tetap mencegah publikasi ganda.
- Penggabungan memakai kunci `(brand, publishedDate)`: duplikat identik digabung menjadi satu titik, duplikat konflik ditolak, koreksi tanggal yang sama mengganti satu titik, dan data parsial atau rusak mempertahankan nilai valid tersimpan. Riwayat yang diterbitkan mencakup 30 hari kalender Jakarta (inklusif) ditambah nilai valid terakhir tiap merek meskipun lebih lama.

## Pemantauan

Setiap proses mengembalikan laporan terstruktur berisi `status`, `failureKind`, `reason`, slot, mode, tanggal, `startedAt`, `finishedAt`, `requestedBrands`, status dan tanggal publikasi per merek, daftar kegagalan per merek, kuota adapter, dan `published`. Status dibedakan menjadi `completed` (semua merek yang diminta berhasil), `partial` (sebagian berhasil dan tetap diterbitkan), `failed` (tidak ada merek yang dapat diterbitkan atau penulisan gagal), dan `skipped` (`outside-schedule`, `locked`, `up-to-date`). `failureKind` membedakan `provider` dan `storage`. Saat semua sumber gagal, berkas kosong tidak diterbitkan dan berkas valid sebelumnya dipertahankan. `finishedAt` memakai clock yang dapat diinjeksi pada saat proses selesai, bukan `startedAt`. Laporan tidak memuat kunci API, informasi autentikasi, atau data pribadi dan dapat diteruskan melalui `onReport` ke log atau pemantauan host.

## Cache lokal dan pembaruan

- Store publik `goldPriceCache` memakai kunci gabungan `[brand+publishedDate]` dan berada di luar `StoreName`, skema entitas pribadi, operasi keuangan, serta backup. Migrasi Dexie versi 3 membuat store ini kosong tanpa mengubah data pribadi lama, dan kegagalan upgrade dibatalkan tanpa reset.
- Setiap baris cache mengikuti kontrak harga publik ditambah `generatedAt` berkas. Penulisan melakukan penggabungan per `(brand, publishedDate)`: respons parsial tidak menghapus merek yang tidak disertakan, respons kosong mempertahankan cache valid beserta metadata terbaru, koreksi tanggal sama mengganti satu titik, dan respons lebih lama ditolak berdasarkan `generatedAt` sehingga tidak menimpa data lebih baru. Retensi 30 hari kalender Jakarta inklusif ditambah harga terakhir setiap merek yang lebih lama diterapkan saat penggabungan, dan seluruh perubahan ditulis atomik dalam satu transaksi IndexedDB.
- Validasi waktu memakai clock yang dapat diinjeksi. `generatedAt` dan `fetchedAt` ditolak bila melewati waktu sekarang lebih dari toleransi clock skew 5 menit (menyerap selisih jam perangkat/server dan durasi singkat job tanpa menerima timestamp masa depan), `fetchedAt` tidak boleh setelah `generatedAt`, dan `publishedDate` mengikuti kalender Asia/Jakarta dari waktu pengambilan. Respons rusak, HTML fallback, HTTP gagal, koneksi terputus, dan timestamp tidak wajar mempertahankan cache valid.
- Cache lama yang berisi timestamp tidak valid dibersihkan otomatis saat dibaca atau ditulis: baris tidak valid dihapus, baris valid lain dipertahankan, metadata dibangun ulang dari baris valid, dan respons valid berikutnya dapat melanjutkan pembaruan tanpa menghapus database atau data pribadi.
- Aplikasi membaca cache segera melalui observasi IndexedDB, lalu mengambil satu berkas `/gold-prices.json` untuk semua pengguna. Permintaan memakai `GET`, `cache: "no-store"`, `credentials: "omit"`, `referrerPolicy: "no-referrer"`, header `Accept: application/json` saja, tanpa query maupun body. Permintaan bersamaan digabung dan divalidasi kontrak C1 sebelum ditulis.
- Pemeriksaan otomatis berjalan saat aplikasi dibuka, saat `online`, saat aktif pada hari Jakarta baru melalui `useJakartaToday`, dan setelah jadwal publikasi 10.00, 13.00, dan 16.00 WIB dengan jeda 5 menit selama halaman terbuka. Listener dan timer dibersihkan saat provider dilepas. Aksi `refresh` pada `useGoldPrices` disediakan untuk tombol Perbarui.
- Uji C3 mencakup profil baru offline, cache 4 hari, pergantian hari, respons terbalik, pemulihan online, URL/header/body publik, dan pembersihan listener/timer.

## Harga manual dan kompatibilitas data lama

- Store pribadi `goldManualPrices` ditambahkan pada migrasi Dexie versi 4 dengan merek unik, tanggal berlaku maksimal hari ini, dan buyback Rupiah positif aman. Store ini terpisah dari cache publik dan tidak pernah mengubah transaksi, saldo, atau modal.
- Halaman `/emas` menyediakan Isi harga manual, ubah, dan hapus untuk merek standar maupun kustom saat harga otomatis hari ini belum tersedia. Acuan aktif ditampilkan eksplisit dengan nominal, label `Manual`/`Otomatis`, sumber, tanggal, dan alasan prioritas dari `resolveGoldPriceReferences`; harga manual tersimpan dibedakan dari acuan aktif. Jika harga otomatis belum ada, teks tidak menyatakan harga manual lebih baru. Nilai buyback disamarkan serta aksi disembunyikan dalam mode privat.
- Form memakai label `Tanggal acuan` dengan petunjuk tanggal publikasi acuan manual maksimal hari ini. Draft tambah/edit dilindungi `useBlocker` dan `useBeforeUnload`; hanya satu editor antara saldo awal dan harga manual yang boleh aktif, koordinasi dilakukan di halaman Emas, navigasi internal/browser back-forward/saat menyimpan terblokir, Batal mempertahankan input/error, dan Buang perubahan membersihkan draft sebelum melanjutkan navigasi.
- Acuan per merek memakai tanggal terbaru; harga otomatis menang pada tanggal sama. Grafik penyedia hanya memakai riwayat harga otomatis. Harga transaksi, kas, gram, dan modal tetap tersimpan apa adanya.
- `normalizeLegacyBackup` menormalkan backup lama tanpa `goldOpenings` atau `goldManualPrices` menjadi daftar kosong, mengisi `openingCost` yang tidak ada dengan `null`, dan menolak bentuk data yang hadir tetapi tidak valid. Cache publik tidak termasuk data backup.
- Uji C4 mencakup migrasi v3→v4 dan rollback, prioritas tanggal, konflik dua tab, operasi offline, hapus manual, serta kas dan gram yang identik setelah acuan berubah. Tangkapan layar tinjauan ada di `docs/review/gold-price-service/`.

## Tindak lanjut review Fase 3B

Review final PR #22 menemukan empat P2 dan dua P3 yang seluruhnya ditangani tanpa migrasi database tambahan: penggabungan cache parsial/kosong dan retensi 30 hari, validasi clock/timestamp serta pemulihan metadata cache, pemulihan stale lock dengan kepemilikan owner, perlindungan draft harga manual lintas navigasi dengan koordinasi editor, tampilan nominal acuan aktif berbasis `resolveGoldPriceReferences`, dan status job eksplisit (`completed`/`partial`/`failed`/`skipped`) dengan `failureKind` serta waktu selesai aktual. Regression test terkait ditambahkan pada modul domain, cache, job, dan komponen Emas; tangkapan layar sintetis terbaru berada di `docs/review/gold-price-service/`.

Provider harga nyata, integrasi otomatis produksi, scheduler host, serta bukti perbandingan dua tanggal publikasi tetap belum terverifikasi/tertunda. Pengujian Android nyata ditunda ke Fase 6 dan Fase 3B belum selesai sampai PR-16 dikerjakan.

## Berkas

- `src/gold/price-source.ts`: antarmuka adapter dan adapter fixture deterministik.
- `src/gold/price-publication.ts`: validasi, penggabungan, koreksi, retensi, dan pemangkasan 30 hari.
- `src/gold/price-job.ts`: slot jadwal, retry selektif, kunci, laporan, dan publikasi.
- `src/gold/price-store.ts`: penyimpanan berkas atomik, cadangan, dan kunci.
- `src/data/gold-price-cache.ts`: store publik IndexedDB, observasi, validasi, dan perlindungan respons terlambat.
- `src/gold/price-refresh.ts`: pengambilan `/gold-prices.json`, validasi, opsi jaringan aman, dan jadwal pemeriksaan.
- `src/gold/GoldPriceProvider.tsx`, `src/gold/gold-price-context.ts`: state cache, aksi Perbarui, listener, timer, dan hook `useGoldPrices`.
- `src/gold/manual-prices.ts`, `src/gold/price-reference.ts`: validasi dan penyimpanan harga manual pribadi serta pemilihan acuan per merek.
- `src/gold/GoldManualPrices.tsx`: panel Isi/ubah/hapus harga manual, label prioritas, dan perlindungan mode privat.
- `src/data/backup-legacy.ts`: normalisasi backup lama dan validasi data pribadi.
