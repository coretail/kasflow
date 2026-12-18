# Verifikasi sumber harga emas harian

Diperiksa: 18 Desember 2026 (Asia/Jakarta).

Dokumen ini mencatat perbandingan sumber untuk F11 sebelum job harga emas dibuat. Nilai harga yang dikutip di sini hanya bukti pemeriksaan pada tanggal tersebut, bukan fixture dan tidak dipakai oleh aplikasi atau tes.

## Ringkasan sumber

| Aspek | Galeri 24 | Emas API ID |
| --- | --- | --- |
| URL | <https://galeri24.co.id/harga-emas> | <https://emas.maulanar.my.id/docs> dan <https://emas.maulanar.my.id/pricing> |
| Host | `galeri24.co.id`, HTTPS, halaman dapat diakses | `emas.maulanar.my.id`, HTTPS, dokumentasi dan harga dapat diakses |
| Asal data | Halaman resmi PT Pegadaian Galeri 24 yang dirender server; harga mengacu pada sistem Galeri 24 | Layanan pihak ketiga; dokumentasi dan syarat menyebut pengambilan otomatis dari situs resmi seperti logammulia.com dan galeri24.co.id |
| Hak ambil, simpan, publikasi ulang | `robots.txt` mengizinkan `/harga-emas` (kecuali `/account`, `/auth`, `/cart`, `/checkout`, `/payment`, `/protected`), tetapi tidak ada lisensi atau izin eksplisit untuk menyimpan dan mempublikasikan ulang. Footer menyatakan semua hak dilindungi. | Syarat layanan April 2026 melarang beban berlebih dan mewajibkan batas kuota, tetapi tidak memberikan izin eksplisit untuk menyimpan atau mempublikasikan ulang data. Data berasal dari pihak ketiga dan situs menyatakan hak cipta. |
| Biaya | Tidak ada API atau syarat biaya publik yang ditemukan | Harga publik: Free Rp0, Lite Rp10.000/bulan, Standard Rp39.000/bulan, Pro Rp70.000/bulan, Enterprise khusus |
| Kuota | Tidak diketahui; tidak ada kontrak API publik | Halaman harga: Free 30 hit/bulan (2 RPM), Lite 1.500 hit/bulan (10 RPM), Standard 5.000 hit/bulan (30 RPM), Pro 20.000 hit/bulan (100 RPM); promo 2x kuota berbayar aktif. Buku panduan agen menampilkan angka lama yang berbeda. |
| Autentikasi | Tidak ada API publik; halaman publik tanpa autentikasi | Wajib kunci API untuk produksi melalui header `X-API-Key` atau `Authorization: Bearer`; permintaan tanpa kunci sangat dibatasi atau dapat diblokir |
| Tanggal publikasi | Terlihat per bagian merek, misalnya “Diperbarui Jumat, 18 Desember 2026”; tidak ditemukan field tanggal mesin | `date` tersedia pada `/api/prices/today/{brand}`; `/api/prices` hanya mendokumentasikan `updated_at` dengan format tidak konsisten (timestamp atau tanggal), dan semantik tanggal publikasi sumber tidak dikonfirmasi untuk ketiga merek |
| Harga jual dan buyback 1 g standar | Terlampir pada tabel per merek; lihat di bawah | Dokumentasi mencantumkan `sell_price` dan `buyback_price` dengan filter `brand`, `resource`, dan `weight=1` |

Pemeriksaan halaman Galeri 24 pada 18 Desember 2026 menunjukkan harga 1 g standar:

| Merek | Harga jual | Buyback |
| --- | --- | --- |
| ANTAM | Rp2.511.000 | Rp2.191.000 |
| UBS | Rp2.375.000 | Rp2.191.000 |
| Galeri 24 | Rp2.353.000 | Rp2.215.000 |

Halaman juga memuat varian lain (Dinar G24, Baby Galeri 24, ANTAM Mulia Retro, ANTAM Batik, ANTAM Non Pegadaian, seri UBS lain, dan lainnya) dengan tanggal pembaruan tersendiri, sehingga adapter wajib memilih bagian merek standar dan tidak mencampur varian.

Dokumentasi Emas API ID mendaftarkan kombinasi standar ANTAM (`antam`, `pegadaian`), UBS (`galeri24`, `pegadaian`), dan GALERI 24 (`galeri24`, `pegadaian`), termasuk pecahan 1 g. Karena satu merek dapat berasal dari beberapa sumber, permintaan harus menyebut `brand` dan `resource`. Respons contoh memuat `sell_price` dan `buyback_price`.

## Host dan lingkungan preview

- Kedua host sumber dapat diakses melalui HTTPS saat pemeriksaan.
- Repositori KasFlow belum memiliki situs GitHub Pages (API halaman mengembalikan 404), tidak memiliki deployment tercatat, dan CI hanya membangun serta menguji aplikasi. Lingkungan yang tersedia saat ini adalah `vite preview` lokal dan artefak build di CI.
- Belum ada URL preview publik untuk membandingkan hasil job dengan sumber asli. Perbandingan pada dua tanggal publikasi berbeda belum dapat dilakukan dan menjadi bukti tertunda untuk Fase 3B/Fase 7.

## Keputusan

Belum ada sumber yang memenuhi syarat untuk integrasi otomatis produksi. Galeri 24 menyediakan cakupan 1 g dan tanggal yang jelas, tetapi tanpa API, lisensi penyimpanan, atau izin publikasi ulang. Emas API ID menyediakan API, harga jual dan buyback, serta paket berbayar, tetapi hak publikasi ulang dan semantik tanggal publikasi sumber untuk ketiga merek belum terbukti.

Sesuai batas prompt, C2–C4 dikerjakan dengan adapter fixture untuk pengujian tertutup dan harga manual pengguna. Integrasi otomatis ditandai **belum lulus** sampai pemilik memperoleh izin tertulis yang sesuai dan verifikasi field pada lingkungan uji terpisah. Aplikasi dan CI tidak memanggil sumber nyata.

## Batas bukti

- Pemeriksaan hanya memakai halaman publik, `robots.txt`, dokumentasi, halaman harga, syarat layanan, kebijakan privasi, penafian, dan buku panduan agen pada tanggal di atas.
- Tidak ada akun atau kunci API yang dibuat, tidak ada respons API terautentikasi yang diambil, dan tidak ada pengujian kuota atau laju yang dijalankan.
- Halaman syarat Galeri 24 tidak ditemukan pada jalur yang dicoba; izin penggunaan tidak boleh disimpulkan dari `robots.txt`.
- Dokumen ini bukan nasihat hukum dan tidak menjamin perubahan syarat atau harga setelah tanggal pemeriksaan.

## Bukti perbandingan preview (C2)

Diperiksa kembali: 18 Desember 2026. Karena belum ada sumber dengan hak penggunaan dan publikasi ulang yang terverifikasi serta belum ada URL preview publik, perbandingan hasil job dengan sumber asli belum dapat dijalankan.

| Tanggal publikasi | Sumber | Hasil aktual | Status |
| --- | --- | --- | --- |
| 18 Desember 2026 | Galeri 24 dan Emas API ID | Tidak ada pengambilan otomatis; layanan berjalan dengan fixture | Tertunda |
| 17 Desember 2026 | Galeri 24 dan Emas API ID | Tidak ada pengambilan otomatis; layanan berjalan dengan fixture | Tertunda |

Hasil uji fixture bukan bukti kesesuaian dengan sumber nyata. Bukti dua tanggal publikasi berbeda tetap ditandai tertunda sampai ada izin sumber dan lingkungan preview terpisah.

Status C4: belum ada sumber nyata yang diintegrasikan dan belum ada URL preview publik. Layanan tetap berjalan dengan fixture, cache lokal, dan harga manual pribadi; bukti perbandingan dua tanggal publikasi masih tertunda.
