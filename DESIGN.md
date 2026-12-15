# KasFlow — Desain antarmuka

Panduan implementasi MVP · [Spesifikasi](spec.md) · [Urutan PR](PLANNING.md)

## 1. Arah desain

Pengguna harus bisa menjawab tiga pertanyaan begitu membuka Beranda. Berapa saldo saya sekarang? Berapa yang segera jatuh tempo? Ke mana uang saya pergi bulan ini? Utamakan angka dan tanggal. Gunakan bahasa Indonesia singkat, latar netral, satu warna aksi hijau tua dan ruang kosong untuk memisahkan kelompok. Hindari ornamen di belakang angka dan tumpukan kartu di dalam kartu.

## 2. Navigasi dan tata letak

| Rute | Isi | Aksi utama |
| --- | --- | --- |
| /mulai | Tanggal mulai, nama rekening, saldo awal atau pulihkan JSON | Mulai mencatat |
| / | Beranda dan laporan | Tambah catatan |
| /riwayat | Filter, hasil dan detail melalui /riwayat/:id | Cari, ubah, ekspor CSV |
| /baru | Pilihan jenis dan formulir | Simpan |
| /emas | Valuasi, harga harian, grafik, saldo per merek dan riwayat | Catat saldo awal, beli atau jual |
| /tagihan | Aktif, Lunas dan detail melalui /tagihan/:id | Bayar |
| /pengaturan | Rekening, kategori, tampilan, backup, versi dan status offline | Ekspor atau pulihkan |

- **320–767 px** gunakan satu kolom, margin 16 px (12 px pada 320), navigasi bawah Beranda, Riwayat, Tambah, Tagihan, Pengaturan. Gunakan ikon dan label. Sisakan ruang untuk safe area dan konten terakhir. Bila label tidak muat gunakan “Atur” dengan nama aksesibel “Pengaturan”.
- **768–1023 px** gunakan dua kolom untuk ringkasan dan laporan bila cukup ruang. Pertahankan navigasi bawah. Formulir maksimal 560 px di tengah.
- **≥1024 px** gunakan sidebar 224 px dengan tombol Tambah catatan, konten maksimal 1200 px terpusat, gutter 24 px. Beranda memakai 8 kolom untuk laporan dan 4 untuk tagihan. Riwayat dapat memakai tabel.
- Formulir penuh di HP, panel kanan di desktop dengan URL yang sama. Tombol kembali menutup panel, mengembalikan fokus dan mempertahankan filter serta posisi gulir. Tanyakan sebelum membuang perubahan. Jangan tampilkan dua tombol utama untuk aksi yang sama.

## 3. Beranda

Contoh pada 15 Desember 2026 dengan data rekonsiliasi dari spec. Jadwal berikutnya Rp400.000 pada 5 Januari 2027.

```text
KasFlow                          [Sembunyikan]
Saldo aktual
Rp6.100.000
Kewajiban aktif                    Rp800.000
Saldo setelah kewajiban          Rp5.300.000

Tabungan emas · 1,1000 g          Lihat emas
Estimasi buyback                 Rp2.424.400
Tagihan berikutnya                 Lihat semua
SPayLater · 5 Jan 2027             Rp400.000

  Mingguan   [Bulanan]   Tahunan
  ‹          Desember 2026          ›     Kini
Uang masuk                       Rp5.000.000
Uang keluar                        Rp900.000
Arus kas bersih                 +Rp4.100.000
[Grafik masuk dan keluar]       [Lihat tabel]
Pendapatan                       Rp5.000.000
Belanja                            Rp500.000
Pembiayaan masuk                         Rp0
Pembiayaan keluar                  Rp400.000
Investasi masuk / keluar            Rp0 / Rp0
Tagihan periode                    Rp400.000
Sisa tagihan periode                     Rp0

Belanja per kategori
Makanan & minuman            100%  Rp500.000

Transaksi terbaru                 Lihat semua
Bayar SPayLater                   −Rp400.000
Belanja                           −Rp500.000
Gaji                            +Rp5.000.000

Beranda   Riwayat   [+]   Tagihan   Pengaturan
```

Jaga saldo dan tagihan berikutnya di atas kontrol periode. Tampilkan tunggakan lebih dulu, lalu jatuh tempo terdekat. Jika tidak ada jadwal bertanggal, tampilkan jumlah utang tanpa tempo atau “Tidak ada tagihan aktif”.

Gunakan batang berpasangan untuk uang masuk dan keluar, legenda dengan simbol berbeda, sumbu mulai nol dan tanggal ringkas. Pada layar sempit kurangi jumlah label sumbu tanpa menghapus titik data. Tooltip bisa diakses lewat sentuhan dan fokus. Sediakan tabel setara berisi tanggal dan nilai lengkap. Urutkan kategori dari terbesar, beri keterangan “Belanja termasuk biaya transfer. Pembayaran tagihan ada di pembiayaan.” Jika total nol, tampilkan pesan kosong. Maksimal lima peristiwa terbaru di bawah laporan.

## 4. Alur utama

### Pertama kali dan pengaturan

Tampilkan pilihan “Mulai dari saldo awal” dan “Pulihkan backup”. Jelaskan “Data tersimpan di browser ini. Buat backup untuk pindah perangkat.” Isikan tanggal hari ini dan nama Tunai yang bisa diganti. Saldo nol valid. Jangan buat data contoh di profil pengguna. Di Pengaturan, tampilkan nominal per rekening, aksi tambah, koreksi saldo awal dengan perbandingan lama dan baru, serta alasan bila arsip diblokir. Kelompokkan kategori per jenis dengan aksi tambah, ubah dan arsip.

### Pencatatan cepat

1. Tombol Tambah membuka pilihan Pengeluaran (default), Pemasukan, Transfer, Utang, PayLater atau Emas. Untuk transaksi uang, fokus pertama pada nominal dengan inputmode numeric, awalan Rp dan pemisah ribuan. Pertahankan posisi kursor ketika mengedit.
2. Untuk belanja atau pendapatan, tampilkan judul, kategori, rekening aktif terakhir dan tanggal hari ini. Catatan opsional dapat dibuka. Untuk transfer, tampilkan asal, tujuan, biaya dan ringkasan total debit.
3. Tampilkan kesalahan di bawah field terkait dan fokuskan kesalahan pertama. Bila saldo negatif, tampilkan saldo hasil transaksi dan izinkan lanjut. Tombol Simpan tetap terjangkau di atas keyboard tanpa menutup field.
4. Saat menyimpan, kunci aksi dan tampilkan “Menyimpan…”. Hanya setelah commit, kembali ke layar asal, perbarui saldo dan umumkan “Transaksi tersimpan”. Jika gagal, pertahankan input. Jika data berubah di tab lain, tawarkan muat ulang setelah memperingatkan perubahan lokal.

### Tabungan emas

Buka /emas lewat ringkasan Beranda atau Tambah → Emas. Pertahankan lima menu bawah di HP. Di desktop sertakan tautan sidebar. Saat kosong tampilkan “Sudah punya emas?” dengan pilihan Catat saldo awal dan Beli emas.

```text
Tabungan emas                       1,1000 g
ANTAM                               1,1000 g
[ Beli emas ]                   [ Jual emas ]

Catat pembelian
Merek         [ ANTAM                     ▾ ]
Berat         [ 0,1250                    g ]
Harga/gram    [ Rp2.000.000              /g ]
Rekening      [ BCA                       ▾ ]
Tanggal       [ 15 Des 2026                 ]
Total debit                       Rp250.000
Saldo ANTAM        1,1000 g  →      1,2250 g
             [ Simpan pembelian ]
```

- Sediakan ANTAM, UBS, Galeri 24 dan Lainnya. Tampilkan input nama saat memilih Lainnya. Saldo awal meminta merek dan berat. Sediakan “Total modal awal (opsional)” dalam Rp dengan bantuan “Kosongkan jika tidak tahu harga perolehan”.
- Gunakan keyboard desimal untuk gram, terima koma atau titik hingga empat desimal. Untuk beli atau jual, tampilkan petunjuk “Masukkan harga efektif per gram, termasuk biaya”. Hitung otomatis total debit atau kredit dan saldo gram setelah transaksi. Total tidak bisa diedit langsung.
- Saat jual, tampilkan gram tersedia untuk merek terpilih. Jika kurang, jelaskan tanggal dan merek yang kekurangan saldo. Tampilkan dampak kas dan gram sebelum mengubah atau menghapus catatan.
- Filter riwayat berdasarkan merek dan aksi. Tampilkan tanggal, berat, harga per gram, rekening dan total. Riwayat umum menampilkan satu baris per jual atau beli. Saldo awal ditandai tanpa mutasi kas. Mode privasi menutupi berat, harga, total dan label aksesibel. Bedakan harga transaksi dari harga pasar dengan label “Harga saat transaksi”.

### Harga harian dan portofolio

Di Beranda, tampilkan estimasi buyback terpisah dari saldo aktual, disertai tanggal harga dan tautan ke /emas. Contoh Beranda menggunakan acuan ilustratif Rp2.204.000/g. Di /emas, urutkan ringkasan, aksi beli dan jual, harga per merek, grafik lalu riwayat. Contoh berikut memakai skenario AC19, berbeda dari contoh form di atas.

```text
Tabungan emas                      [Perbarui]
Estimasi buyback                 Rp11.020.000
5,0000 g · ANTAM               15 Des 2026
Modal tersisa                     Rp9.000.000
Rata-rata beli                  Rp1.800.000/g
Potensi laba           +Rp2.020.000 (+22,44%)
Laba/rugi terealisasi                     Rp0
[ Beli emas ]                     [ Jual emas ]

Harga acuan per gram                  [ANTAM ▾]
Jual penyedia                     Rp2.533.000
Buyback                           Rp2.204.000
Sumber Galeri 24 · 15 Des 2026
[Grafik 30 hari]                  [Lihat tabel]
```

- Jelaskan “Estimasi memakai harga buyback pecahan 1 gram. Nilai yang diterima bisa berbeda menurut pecahan dan biaya.” Setiap merek memiliki berat, estimasi, modal dan hasil sendiri. Total portofolio mengikuti cakupan data pada F12. Gunakan tanda +/− dan teks Laba atau Rugi.
- Tampilkan tanggal publikasi di samping sumber. Bila harga lama, gunakan “Harga terakhir · 14 Des 2026”. Setelah lebih dari tiga hari, tambahkan “Harga kedaluwarsa”. Saat offline tampilkan cache dan status offline. Jika pembaruan gagal, pertahankan tampilan lama dengan pesan “Belum bisa memperbarui harga”. Perbarui tidak mengubah tanggal publikasi.
- Tanpa harga, tampilkan gram dan “Belum ada harga”. Jika hanya sebagian merek bernilai, beri label “Estimasi parsial · 1 dari 2 merek” di Beranda dan /emas. Tunjukkan merek yang belum tercakup. Jika ada tanggal berbeda, tampilkan rentang tanggal. Untuk modal kosong tampilkan “Belum diketahui” pada hasil terkait dan tautan Lengkapi modal awal.
- Bila harga hari ini belum tersedia, tawarkan “Isi harga manual” dengan merek, tanggal dan buyback Rp/g. Tampilkan sumber Manual, aksi edit/hapus dan petunjuk bahwa harga otomatis pada tanggal sama atau lebih baru akan dipakai. Pisahkan aksi ini dari form jual dan beli.
- Grafik garis 30 hari memakai pemilih merek, garis solid untuk buyback dan putus-putus untuk harga jual, tooltip tanggal dan tabel aksesibel. Sisakan celah untuk hari tanpa publikasi. Jika baru ada satu titik, tampilkan titik dan keterangan “Riwayat baru tersedia satu hari”. Jangan menampilkan kurva buatan.
- Dalam mode privasi, tutupi gram, modal, harga, persentase dan hasil termasuk grafik, tabel, tooltip serta label pembaca layar. Di HP susun vertikal, di desktop sandingkan ringkasan dengan grafik.

### Tagihan

- Form meminta jenis, pihak, judul, tanggal, status baru atau sudah ada, total termasuk biaya, tenor dan jatuh tempo pertama. Untuk pinjaman baru tambahkan dana diterima dan rekening tujuan. Pratinjau seluruh jadwal dan perubahan kas sebelum simpan.
- Daftar Aktif diurutkan lewat tempo, hari ini, segera, terjadwal, tanpa tempo. Setiap baris menampilkan pihak, sisa, tanggal, badge urgensi dan progres seperti “2 dari 6 lunas”. Pisahkan tab Lunas.
- Detail berisi total, dibayar, sisa, jadwal dengan status tiap baris dan riwayat pembayaran. Tombol Bayar mengisi sisa cicilan terdekat yang bisa diubah. Tombol Lunasi mengisi seluruh sisa. Tampilkan rekening, tanggal, alokasi dan sisa baru sebelum konfirmasi.
- Koreksi pembayaran melalui detail. Saat kontrak terkunci, jelaskan “Batalkan pembayaran terkait sebelum mengubah jadwal.” Sembunyikan aksi bayar ketika lunas.

### Riwayat dan penghapusan

Pencarian di atas daftar, tombol Filter dengan jumlah filter aktif, chip yang bisa dilepas dan Reset. Kelompokkan per tanggal. Tampilkan judul, rekening, jenis, nominal rata kanan dan tanda + atau −. Transfer memakai panah asal ke tujuan dan biaya terpisah. Tagihan tanpa mutasi diberi label “Tanpa arus kas”. Buka detail sumber untuk mutasi terkait pembayaran atau pinjaman.

Dialog hapus menyebut nama dan dampak, misalnya “Hapus pembayaran Rp400.000? Saldo BCA naik Rp400.000 dan sisa tagihan naik Rp400.000.” Fokus awal pada Batal. Gunakan tombol spesifik “Hapus pembayaran”.

### Backup dan pemulihan

Pengaturan menampilkan tanggal ekspor terakhir, pengingat dan tombol Ekspor JSON. CSV ada di Riwayat. Beri tahu bahwa file berisi nominal asli dan tidak terenkripsi. Urutan restore adalah pilih file, validasi, tampilkan perbandingan data, ekspor data lama bila ada, konfirmasi “Ganti seluruh data”, lalu tampilkan hasil. Sediakan Batal sampai sebelum commit. File rusak menampilkan “Backup tidak valid. Data Anda tetap tersimpan.” Jangan menawarkan reset sebagai solusi otomatis.

## 5. Sistem visual

| Token | Terang | Gelap |
| --- | --- | --- |
| Latar | #F6F8F7 | #0D1715 |
| Permukaan | #FFFFFF | #152420 |
| Teks utama | #142921 | #EFFAF5 |
| Teks sekunder | #475D55 | #B4C9C1 |
| Aksi utama dan pemasukan | #08664E | #6EE7B7 |
| Teks di atas tombol utama | #FFFFFF | #09271D |
| Pengeluaran dan bahaya | #B42318 | #FDA29B |
| Segera | #795500 | #FACC15 |
| Hari ini | #A13D06 | #FDBA74 |
| Fokus | #1D4ED8 | #93C5FD |

Gunakan variabel CSS semantik dengan tema sistem, terang atau gelap. Font sistem sans-serif, angka tabular, saldo 28–36 px tebal, judul 20–24 px, isi dan input 16 px, keterangan 14 px. Skala jarak 4, 8, 12, 16, 24, 32 px. Radius kontrol 10 px dan panel 16 px. Nominal panjang mendapat baris sendiri sebelum ukuran teks diperkecil. Jangan potong angka dengan elipsis.

## 6. Keadaan khusus dan verifikasi

| Kondisi | Respons antarmuka |
| --- | --- |
| Memuat data | Skeleton singkat, jangan tampilkan saldo nol sementara |
| Belum ada transaksi | “Belum ada transaksi” dan aksi Tambah catatan |
| Filter kosong | “Tidak ada hasil” dan Reset filter |
| Offline siap | Indikator “Offline · tersimpan di perangkat”, tetap bisa mencatat |
| Cache belum lengkap | “Buka kembali saat online untuk menyiapkan akses offline” |
| Kuota penuh | Pesan persisten, coba lagi dan ekspor data yang tersimpan |
| Versi baru | Tawarkan Perbarui atau Nanti, lindungi input belum tersimpan |
| Nominal tersembunyi | Ganti nilai dengan ••••, sembunyikan grafik, tooltip, input lama dan nilai dari label pembaca layar. Minta tampilkan kembali sebelum edit atau ekspor |

Target area sentuh minimal 44 × 44 px. Gunakan label eksplisit, fokus terlihat, urutan tab logis, Escape untuk menutup dialog, pengumuman status via live region dan reduced motion. Targetkan kontras teks biasa minimal 4,5:1 dan kontrol 3:1. Bedakan status dengan ikon dan teks. Periksa kedua tema, zoom 200%, keyboard, TalkBack, angka panjang, data kosong, offline dan kegagalan simpan. Uji waktu catat dari ketukan Tambah sampai konfirmasi sukses dengan rekening dan kategori sudah tersedia.
