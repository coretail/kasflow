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
- Penggabungan memakai kunci `(brand, publishedDate)`: duplikat identik digabung menjadi satu titik, duplikat konflik ditolak, koreksi tanggal yang sama mengganti satu titik, dan data parsial atau rusak mempertahankan nilai valid tersimpan. Riwayat yang diterbitkan mencakup 30 hari kalender Jakarta (inklusif) ditambah nilai valid terakhir tiap merek meskipun lebih lama.

## Pemantauan

Setiap proses mengembalikan laporan terstruktur berisi status, alasan, slot, daftar merek yang diminta, status dan tanggal publikasi per merek, kegagalan per merek, serta kuota dari adapter. Laporan dapat diteruskan melalui `onReport` ke log atau pemantauan host. Tidak ada data pengguna yang dikirim atau disimpan dalam layanan.

## Cache lokal dan pembaruan

- Store publik `goldPriceCache` memakai kunci gabungan `[brand+publishedDate]` dan berada di luar `StoreName`, skema entitas pribadi, operasi keuangan, serta backup. Migrasi Dexie versi 3 membuat store ini kosong tanpa mengubah data pribadi lama, dan kegagalan upgrade dibatalkan tanpa reset.
- Setiap baris cache mengikuti kontrak harga publik ditambah `generatedAt` berkas. Respons yang lebih lama dari `generatedAt` tersimpan ditolak sehingga respons terlambat tidak menimpa data lebih baru. Respons rusak, HTML fallback, HTTP gagal, dan koneksi terputus mempertahankan cache valid.
- Aplikasi membaca cache segera melalui observasi IndexedDB, lalu mengambil satu berkas `/gold-prices.json` untuk semua pengguna. Permintaan memakai `GET`, `cache: "no-store"`, `credentials: "omit"`, `referrerPolicy: "no-referrer"`, header `Accept: application/json` saja, tanpa query maupun body. Permintaan bersamaan digabung dan divalidasi kontrak C1 sebelum ditulis.
- Pemeriksaan otomatis berjalan saat aplikasi dibuka, saat `online`, saat aktif pada hari Jakarta baru melalui `useJakartaToday`, dan setelah jadwal publikasi 10.00, 13.00, dan 16.00 WIB dengan jeda 5 menit selama halaman terbuka. Listener dan timer dibersihkan saat provider dilepas. Aksi `refresh` pada `useGoldPrices` disediakan untuk tombol Perbarui.
- Uji C3 mencakup profil baru offline, cache 4 hari, pergantian hari, respons terbalik, pemulihan online, URL/header/body publik, dan pembersihan listener/timer.

## Berkas

- `src/gold/price-source.ts`: antarmuka adapter dan adapter fixture deterministik.
- `src/gold/price-publication.ts`: validasi, penggabungan, koreksi, retensi, dan pemangkasan 30 hari.
- `src/gold/price-job.ts`: slot jadwal, retry selektif, kunci, laporan, dan publikasi.
- `src/gold/price-store.ts`: penyimpanan berkas atomik, cadangan, dan kunci.
- `src/data/gold-price-cache.ts`: store publik IndexedDB, observasi, validasi, dan perlindungan respons terlambat.
- `src/gold/price-refresh.ts`: pengambilan `/gold-prices.json`, validasi, opsi jaringan aman, dan jadwal pemeriksaan.
- `src/gold/GoldPriceProvider.tsx`, `src/gold/gold-price-context.ts`: state cache, aksi Perbarui, listener, timer, dan hook `useGoldPrices`.
