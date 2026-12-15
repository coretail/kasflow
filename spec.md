# KasFlow — Spesifikasi produk dan teknis

Versi 1.2 · 15 Desember 2026 · Acuan implementasi MVP

[Desain antarmuka](DESIGN.md) · [Rencana implementasi dan PR](PLANNING.md)

## 1. Tujuan dan batas produk

KasFlow membantu satu pengguna mencatat uang yang benar-benar berpindah, melihat saldo seluruh rekening, dan mengetahui berapa yang masih harus dibayar. Pengguna dapat mencatat transaksi di Android tanpa koneksi setelah aplikasi siap offline, lalu memindahkan data ke laptop lewat backup.

MVP menyimpan data pribadi secara lokal tanpa login atau sinkronisasi antarperangkat. Layanan terjadwal hanya menerbitkan harga emas publik. Setiap profil browser dan alamat situs memiliki data sendiri. Memasang PWA di perangkat lain tidak memindahkan data. Gunakan IDR tanpa pecahan dan zona laporan Asia/Jakarta.

| ID | Kebutuhan MVP | Hasil bagi pengguna |
| --- | --- | --- |
| F01 | Pengaturan awal dan rekening | Buat minimal satu dompet, isi saldo awal, tambah dan arsipkan rekening, koreksi saldo awal |
| F02 | Kategori dan transaksi | Tambah, lihat, edit, hapus pemasukan atau pengeluaran, kelola kategori per jenis |
| F03 | Transfer | Pindah dana antar rekening dengan biaya opsional |
| F04 | Riwayat | Cari judul, catatan atau pihak, filter jenis, kategori, rekening dan rentang tanggal, buka detail |
| F05 | Utang dan PayLater | Catat pinjaman diterima, kewajiban lama atau pembelian kredit, buat jadwal dan lihat sisa |
| F06 | Pembayaran | Bayar sebagian, lunasi lebih awal, telusuri dan koreksi pembayaran, lihat peringatan jatuh tempo |
| F07 | Beranda dan laporan | Lihat saldo, kewajiban, arus kas, grafik dan pengeluaran per kategori |
| F08 | Portabilitas | Backup dan pulihkan JSON, ekspor laporan CSV, lihat waktu ekspor backup terakhir |
| F09 | PWA dan preferensi | Instal di Chrome Android, gunakan offline, ganti tema dan sembunyikan nominal |
| F10 | Tabungan emas | Catat saldo awal, beli dan jual per gram, lihat kepemilikan dan riwayat per merek |
| F11 | Harga emas harian | Harga jual dan buyback per merek, sumber, tanggal, grafik, cache offline dan harga manual |
| F12 | Valuasi emas | Estimasi rupiah per merek dan total, modal rata-rata tertimbang, laba/rugi potensial dan terealisasi |

Di luar MVP ada piutang, anggaran, transaksi berulang, target tabungan, lampiran, kalkulator bunga, notifikasi sistem, PIN, enkripsi backup, multi-mata uang dan sinkronisasi. Peringatan dalam aplikasi tetap wajib. Tidak ada koneksi ke bank atau penyedia PayLater.

## 2. Aturan uang dan tanggal

Semua nominal adalah integer Rupiah yang aman untuk operasi JavaScript. Nominal transaksi harus positif. Saldo awal boleh nol atau negatif, biaya boleh nol. Tolak input pecahan, nilai tidak valid dan hasil penjumlahan di luar batas aman. Tampilkan dengan Intl.NumberFormat untuk id-ID. Saldo negatif diizinkan dengan peringatan.

Saat mulai, pilih tanggal awal pembukuan dan saldo tiap rekening sebelum transaksi pertama pada tanggal itu. Rekening baru boleh memiliki tanggal awal berbeda. Tolak arus kas sebelum tanggal awal rekening terkait atau setelah hari ini. Tanggal awal terkunci setelah ada mutasi. Koreksi saldo awal harus menampilkan dampaknya dan meminta konfirmasi. Arsipkan rekening hanya saat saldo nol, pertahankan riwayatnya.

| Peristiwa | Perubahan kas | Kelompok laporan |
| --- | ---: | --- |
| Saldo awal | Sesuai nilai awal | Di luar arus kas periode |
| Pemasukan | +nominal | Pendapatan |
| Pengeluaran | −nominal | Belanja sesuai kategori |
| Transfer A ke B | A −nominal, B +nominal | Transfer internal, dampak gabungan nol |
| Biaya transfer | A −biaya | Belanja kategori Biaya admin |
| Terima pinjaman baru | +dana diterima | Pembiayaan masuk |
| Catat utang lama atau beli dengan PayLater | 0 | Menambah kewajiban |
| Bayar utang atau PayLater | −pembayaran | Pembiayaan keluar, satu kali |
| Beli emas | −total beli | Investasi keluar |
| Jual emas | +total jual | Investasi masuk |
| Emas yang sudah dimiliki saat mulai | 0 | Saldo awal emas |

Untuk MVP, semua pembayaran kewajiban termasuk biaya yang sudah disepakati masuk pembiayaan keluar. Jangan membuat pengeluaran kedua ketika mencatat pembelian PayLater atau membayar cicilan. Analisis kategori hanya mencakup belanja tunai dan biaya transfer. Jelaskan cakupan ini di laporan.

- **Saldo aktual** = jumlah saldo awal + seluruh arus masuk − seluruh arus keluar sampai hari ini. Hitung per rekening lalu jumlahkan. Transfer memengaruhi dua rekening.
- **Pendapatan dan belanja** hanya memuat kelompok masing-masing. **Uang masuk** = pendapatan + pembiayaan masuk + investasi masuk. **Uang keluar** = belanja + pembiayaan keluar + investasi keluar.
- **Arus kas bersih periode** = uang masuk − uang keluar pada periode tersebut. Transfer internal dikecualikan dari kedua sisi laporan gabungan.
- **Kewajiban aktif** = jumlah sisa seluruh cicilan hari ini. **Saldo setelah kewajiban** = saldo aktual − kewajiban aktif. Angka kedua merupakan simulasi jika semua kewajiban dilunasi sekarang.
- **Tagihan periode** = jumlah nominal terjadwal dengan tanggal jatuh tempo dalam periode, termasuk yang telah lunas. Tampilkan sisa hari ini dari jadwal tersebut secara terpisah. Pembayaran mengikuti tanggal uang keluar. Tunggakan dari periode sebelumnya tetap muncul di Tagihan.

Contoh rekonsiliasi. Saldo awal Rp2.000.000, gaji Rp5.000.000, belanja tunai Rp500.000, pembelian PayLater Rp1.200.000 dan pembayaran Rp400.000 menghasilkan saldo Rp6.100.000, sisa Rp800.000, saldo setelah kewajiban Rp5.300.000 dan arus kas bersih Rp4.100.000.

### Periode laporan

Gunakan tanggal kalender YYYY-MM-DD untuk peristiwa dan jatuh tempo. Gunakan waktu UTC ISO 8601 untuk metadata. Hari ini mengikuti Asia/Jakarta, termasuk saat perangkat berada di zona berbeda. Hitung ulang saat aplikasi aktif kembali dan saat berganti hari.

| Pilihan | Batas inklusif | Titik grafik |
| --- | --- | --- |
| Mingguan | Senin sampai Minggu | Harian |
| Bulanan (default) | Awal sampai akhir bulan | Harian |
| Tahunan | Januari sampai Desember | Bulanan |

Sediakan periode sebelumnya, berikutnya dan kembali ke periode berjalan. Isi interval kosong dengan nol. Pemilih periode hanya mengubah laporan, bukan saldo aktual, kewajiban aktif atau daftar terbaru. Periode mendatang dapat menampilkan jadwal tagihan.

## 3. Alur dan validasi

### Transaksi

Judul wajib setelah spasi tepi dibuang. Pilih rekening aktif, kategori yang sesuai jenis, nominal dan tanggal (default hari ini). Catatan opsional. Kategori awal pendapatan meliputi Gaji, Bonus, Freelance, Penjualan dan Lainnya. Untuk belanja, sediakan Makanan & minuman, Transportasi, Belanja, Tagihan, Kesehatan, Hiburan, Pendidikan, Rumah, Biaya admin dan Lainnya. Nama unik per jenis setelah normalisasi spasi dan huruf. Kategori sistem Biaya admin dikunci. Arsip tidak merusak referensi lama.

Transfer memakai rekening berbeda dan satu catatan internal beserta biaya. Edit atau hapus harus memengaruhi kedua saldo dan biaya sekaligus. Riwayat menampilkan satu baris per peristiwa, terbaru dulu menurut tanggal lalu waktu pembuatan dan ID. Gabungkan filter dengan logika DAN. Pencarian mengabaikan kapitalisasi. Rentang harus valid. Sertakan utang dan PayLater dalam filter dengan penanda peristiwa tanpa arus kas.

### Tabungan emas

- Pilih ANTAM, UBS, Galeri 24 atau Lainnya dengan nama wajib. Normalisasi spasi dan kapitalisasi agar merek yang sama digabung. Pilihan awal mengacu pada [daftar produk Galeri 24](https://galeri24.co.id/harga-emas). Harga transaksi diisi manual, termasuk saat offline. Harga acuan harian tidak pernah menimpa transaksi.
- Saldo awal mencatat gram yang sudah dimiliki pada awal pembukuan, satu entri per merek tanpa rekening. Total modal awal dalam Rupiah boleh diisi jika diketahui, wajib positif bila diisi. Untuk beli dan jual, wajib isi merek, berat gram, harga transaksi dalam Rp per gram, rekening dan tanggal. Gunakan harga efektif yang sudah memperhitungkan biaya. Catatan opsional.
- Terima koma atau titik desimal tanpa pemisah ribuan untuk berat, maksimal empat desimal dan minimal 0,0001 g. Simpan berat dalam unit 0,0001 g sebagai integer. Harga per gram harus berupa integer Rupiah positif. Hitung total sekali dengan aritmetika integer presisi penuh, bulatkan ke Rupiah terdekat (setengah ke atas) dan tolak hasil nol atau di luar batas aman.
- Saldo gram per merek = awal + beli − jual. Total gram adalah jumlah semua merek. Pisahkan gram dari saldo kas. Tampilkan jual dan beli sebagai arus investasi di laporan tanpa memasukkannya ke pendapatan atau belanja.
- Urutkan saldo awal terlebih dahulu, lalu mutasi menurut tanggal, createdAt dan ID. Saat tambah, edit atau hapus, hitung ulang riwayat merek lama dan baru dalam transaksi atomik. Tolak jika saldo merek pernah negatif, termasuk akibat transaksi mundur atau penjualan bersamaan. Koreksi harus memperbarui kas dan gram bersama.

### Harga emas harian (F11)

- Layanan terjadwal mengambil harga jual dan buyback pecahan 1 gram ANTAM, UBS dan Galeri 24 pukul 10.00 WIB. Jika gagal atau data suatu merek belum bertanggal hari ini, ulangi untuk data yang belum lengkap pukul 13.00 dan 16.00 WIB. Gunakan tanggal publikasi sumber dalam kalender Jakarta, bukan tanggal unduh.
- Pilih penyedia setelah memverifikasi izin penggunaan dan publikasi ulang, cakupan, biaya dan kuota. Simpan kunci hanya di layanan. Validasi merek, varian standar, pecahan, IDR/g, tanggal tidak di masa depan dan kedua harga berupa integer positif aman. Pertahankan data valid terakhir per merek bila hasil rusak atau lebih lama. Koreksi pada tanggal sama mengganti titik tersebut.
- Terbitkan satu berkas publik /gold-prices.json untuk semua pengguna. Isi schemaVersion, generatedAt UTC dan prices berisi brand, source, publishedDate, sellPerGram, buybackPerGram dan fetchedAt UTC. Sertakan riwayat 30 hari kalender serta harga valid terakhir tiap merek meski lebih lama. Jangan mengirim gram, merek pilihan, transaksi atau saldo ke server.
- Baca cache IndexedDB segera. Periksa berkas saat aplikasi dibuka, kembali online atau aktif kembali di hari baru dan setelah jadwal berikutnya jika halaman tetap aktif. Tombol Perbarui memeriksa berkas tanpa memicu pengambilan dari penyedia. Validasi ulang sebelum menyimpan. Jangan biarkan cache aset PWA menyajikan harga lama sebagai harga baru.
- Tampilkan tanggal dan sumber per merek. Jika tanggal berbeda dari hari ini, tandai harga terakhir. Beri peringatan kedaluwarsa setelah lebih dari tiga hari kalender. Grafik menampilkan harga jual dan buyback per merek selama 30 hari, biarkan tanggal kosong sebagai celah.
- Untuk merek tanpa harga hari ini, izinkan input buyback manual positif dalam Rp/g beserta tanggal berlaku sampai hari ini. Gunakan acuan terbaru antara manual dan otomatis, utamakan otomatis bila tanggal sama. Beri label Manual dan izinkan koreksi atau hapus. Pisahkan input ini dari grafik penyedia dan harga transaksi.

### Valuasi dan modal per merek (F12)

1. Estimasi = berat tersisa × buyback acuan per gram, dibulatkan sekali per merek ke Rupiah terdekat seperti transaksi emas. Jumlahkan nilai per merek. Ini perkiraan sebelum biaya penjualan dan perbedaan pecahan. Perubahan harga hanya memengaruhi estimasi dan laba/rugi potensial, tidak mengubah saldo kas, arus kas, jumlah gram atau transaksi.
2. Jika suatu merek bersaldo positif belum memiliki harga, tetap tampilkan gramnya. Tandai subtotal yang dapat dihitung sebagai parsial dengan jumlah merek tercakup. Jika seluruh harga kosong, tampilkan “Belum ada harga”. Sertakan peringatan bila ada harga lama dan jangan beri label hari ini pada gabungan tanggal berbeda.
3. Hitung ulang berdasarkan urutan transaksi per merek. Modal berjalan dimulai dari modal awal lalu bertambah sebesar total pembelian. Harga beli rata-rata tertimbang = modal berjalan ÷ gram tersisa. Saat menjual, alokasikan modal = modal sebelum jual × unit berat terjual ÷ unit berat sebelum jual. Bulatkan setengah ke atas ke Rupiah, gunakan seluruh sisa modal saat menjual habis. Kurangi modal sebesar alokasi. Jangan memakai rata-rata tampilan yang sudah dibulatkan.
4. Laba/rugi terealisasi per penjualan = penerimaan aktual − alokasi modal. Akumulasikan sepanjang riwayat. Laba/rugi potensial = estimasi − modal tersisa. Persentasenya = laba/rugi potensial ÷ modal tersisa × 100%, tampilkan dua desimal hanya jika penyebut positif. Hitung persentase gabungan dari total pada cakupan lengkap.
5. Jika modal awal kosong, modal dan hasil terkait tetap “Belum diketahui” sampai modal dilengkapi atau stok habis. Setelah habis, pembelian baru memulai basis modal baru. Hasil penjualan lama dengan modal tak diketahui tetap tidak tersedia. Jangan menampilkan laba total bila komponennya tidak lengkap. Nilai jual terealisasi dapat dihitung tanpa harga pasar jika modal diketahui.

### Kewajiban dan jadwal

1. Pilih Utang atau PayLater. Isi pihak, judul, tanggal pencatatan, total yang harus dibayar termasuk biaya tetap, tenor bulanan positif (default 1) dan tanggal jatuh tempo pertama. Tanggal pencatatan tidak boleh di masa depan.
2. Utang baru memerlukan rekening tujuan dan nilai dana diterima yang positif, maksimal sebesar total tagihan. Buat satu arus masuk. Untuk kewajiban yang sudah tercermin dalam saldo awal, masukkan hanya sisa dan jadwal tersisa tanpa penerimaan baru. PayLater tidak menambah kas.
3. Jatuh tempo wajib kecuali utang satu kali tanpa tanggal. Jadwal baru dimulai paling cepat pada tanggal pencatatan. Kewajiban lama boleh sudah terlambat. Tanpa tanggal, masukkan ke daftar Tanpa tempo dan kewajiban aktif saja.
4. Bagi total dengan tenor, bulatkan ke bawah dan tambahkan sisa Rupiah ke cicilan terakhir. Tolak cicilan bernilai nol. Pertahankan tanggal acuan asli. Contohnya 31 Januari, 28 atau 29 Februari, lalu 31 Maret.
5. Pembayaran memerlukan rekening, tanggal antara tanggal pencatatan dan hari ini, serta nominal positif maksimal sisa. Alokasikan dari cicilan tertua yang belum lunas, termasuk jika melintasi beberapa cicilan. Pelunasan memakai seluruh sisa. Urutkan pembayaran menurut tanggal, waktu pembuatan lalu ID. Hitung ulang alokasi jika ada koreksi.
6. Status per cicilan dan kontrak diturunkan dari jumlah dibayar. Nol berarti belum lunas, di antara nol dan total berarti sebagian, sama dengan total berarti lunas. Progres 2/6 berarti dua cicilan lunas. Peringatan hanya untuk sisa positif. Lewat tempo jika sebelum hari ini, hari ini jika sama, segera jika H-1 sampai H-3, selebihnya terjadwal.
7. Setelah ada pembayaran, kunci total, jenis, pencairan dan jadwal. Izinkan koreksi judul atau pihak. Untuk mengubah struktur atau menghapus kontrak, batalkan pembayaran terkait terlebih dahulu dengan konfirmasi dampak. Hapus kontrak tanpa pembayaran sekaligus membalik pencairan terkait. Koreksi arus terkait hanya dari detail sumber.

### Konsistensi perubahan

Simpan setiap aksi secara atomik, cegah klik ganda dengan ID operasi yang sama saat mencoba ulang, dan periksa ulang saldo kewajiban dalam transaksi tulis. Tolak timpa dari formulir lama jika versi data sudah berubah di tab lain. Konfirmasi hapus menyebut objek dan dampak pada saldo. Bila gagal, pertahankan input, jangan tampilkan sukses, dan tawarkan coba lagi.

## 4. Arsitektur dan data

React, Vite, TypeScript strict, Tailwind CSS, Lucide, React Router, Recharts, date-fns, Zod, Dexie.js di atas IndexedDB dan vite-plugin-pwa. Gunakan state lokal untuk formulir dan filter. Mulai dengan React hooks. Tambahkan pustaka state lain hanya jika diperlukan.

Alur dependensi dari UI ke layanan aplikasi, fungsi domain murni dan antarmuka repository. Implementasi Dexie bertanggung jawab atas indeks, transaksi, migrasi dan observasi perubahan. Komponen tidak menghitung saldo sendiri. Simpan data bisnis di IndexedDB. Batasi localStorage untuk preferensi tampilan nonfinansial.

| Store | Field inti selain metadata | Indeks utama |
| --- | --- | --- |
| accounts | name, openingBalance, openingDate, archivedAt | archivedAt |
| categories | name, kind, systemKey, archivedAt | kind, systemKey |
| transactions | kind, accountId, destinationId?, categoryId?, amount, fee, date, title, notes?, liabilityId?, gold? | date, accountId, destinationId, categoryId, liabilityId, gold.brand |
| liabilities | kind, origin, party, title, recordedDate, totalDue, term, firstDueDate? | kind, recordedDate |
| installments | liabilityId, sequence, dueDate?, amount | unik (liabilityId, sequence), dueDate |
| payments | liabilityId, transactionId | liabilityId, transactionId unik |
| goldOpenings | brand, weightUnits, openingCost? | brand unik |
| goldManualPrices | brand, publishedDate, buybackPerGram | brand unik |
| settings | startDate, currency, timeZone, schemaVersion | singleton |

Setiap entitas memiliki id UUID, createdAt, updatedAt dan revision untuk pemeriksaan versi. Gunakan penghapusan atomik untuk transaksi MVP dan arsip untuk master. Nilai kosong opsional direpresentasikan sebagai null. Status, saldo, sisa dan alokasi dihitung dari sumber, tidak disimpan sebagai angka terpisah.

- transactions.kind memakai income, expense, transfer, loan_in, repayment, gold_buy atau gold_sell. Transfer menyimpan sumber di accountId dan tujuan di destinationId. Fee hanya untuk transfer. Kategori wajib untuk income dan expense.
- Untuk gold_buy dan gold_sell, gold memuat brand, weightUnits dan pricePerGram. Amount wajib sesuai hasil perhitungan, fee nol dan judul dibuat dari aksi serta merek. Untuk jenis lain gold bernilai null. Validasi ulang total, merek dan saldo kronologis saat restore. Backup lama tanpa goldOpenings dimigrasikan dengan store kosong.
- liabilities.kind memakai debt atau paylater. Origin memakai new atau existing. Satu loan_in per utang baru. Rekening dan dana diterima berasal dari loan_in.
- Satu pembayaran menghubungkan satu repayment dengan kontrak yang sama. Ambil nominal, rekening dan tanggal dari transaksi. Jangan menjumlahkan pembayaran dan transaksi sebagai dua peristiwa kas.
- Migrasi skema harus diuji dengan fixture versi sebelumnya. Bila gagal, batalkan migrasi dan tampilkan pemulihan tanpa reset otomatis.

## 5. Backup, privasi dan offline

- Pisahkan cache publik goldPriceCache dengan kunci (brand, publishedDate) dari store pribadi. Cache dapat dibangun ulang dan dikecualikan dari backup, restore serta pengingat perubahan pribadi. Sertakan harga manual dan modal awal dalam backup. Migrasi backup lama memakai openingCost null dan daftar harga manual kosong.
- JSON UTF-8 berisi app bernilai KasFlow, schemaVersion, exportedAt UTC dan data seluruh store pribadi. Catat waktu pembuatan ekspor terakhir secara lokal setelah proses ekspor berhasil. Browser tidak menjamin file masih tersimpan. Ingatkan setelah ada data tanpa backup atau setelah 7 hari sejak ekspor jika ada perubahan.
- Restore MVP mengganti seluruh data. Periksa identitas aplikasi, versi, struktur, ID unik, referensi, total jadwal, hubungan pembayaran dan batas nominal sebelum mutasi. Migrasikan versi lama yang didukung, tolak versi lebih baru. Tampilkan jumlah per store, saldo dan kewajiban sebelum/sesudah. Ekspor backup data lama sebelum meminta konfirmasi akhir jika ada data. Batalkan jika ekspor gagal atau data berubah sejak pratinjau. Ganti seluruh store pribadi dalam satu transaksi. Tidak ada merge.
- CSV UTF-8 untuk laporan riwayat terfilter saja. Sertakan tanggal, jenis, judul, rekening asal/tujuan, kategori, nominal, biaya, merek, berat gram dan harga per gram. Tandai peristiwa nonkas, kutip kolom sesuai aturan CSV dan netralkan formula pada teks pengguna.
- File backup tidak terenkripsi. Jelaskan risiko akses perangkat bersama, kehilangan perangkat dan penghapusan data situs. Jangan kirim data ke analitik, log produksi atau layanan eksternal. Mode sembunyi hanya menutupi tampilan. Data ekspor tetap lengkap.
- Sajikan melalui HTTPS. Cache aset aplikasi lokal termasuk ikon, font dan rute agar pemuatan ulang offline berfungsi setelah status siap. Beri tahu bila pembaruan tersedia, tunda muat ulang selama ada formulir belum disimpan. Pembaruan cache tidak boleh menghapus IndexedDB. Jika penyimpanan tidak tersedia atau penuh, tampilkan kesalahan dan akses ekspor bila data masih dapat dibaca.

## 6. Target mutu dan penerimaan

Dukung browser desktop stabil Chrome, Edge, Firefox dan Safari serta Chrome Android. Uji 320, 390, 768 dan 1440 px, navigasi keyboard, kontras, pembaca layar dan kedua tema sesuai [DESIGN.md](DESIGN.md). Target input rutin di bawah 10 detik setelah onboarding. Pada build produksi dengan 10.000 transaksi sintetis, target p95 simpan sampai UI diperbarui ≤500 ms dan ganti periode ≤1 detik. Catat perangkat Android, versi browser dan 30 pengulangan setelah pemanasan untuk tiap aksi.

| ID | Skenario | Hasil wajib |
| --- | --- | --- |
| AC01 | Mulai Rp1 juta, tambah Rp500 ribu dan belanja Rp200 ribu | Saldo Rp1,3 juta, arus bersih Rp300 ribu |
| AC02 | Edit belanja Rp100 ribu menjadi Rp150 ribu lalu hapus | Saldo turun tambahan Rp50 ribu lalu kembali ke sebelum belanja |
| AC03 | Transfer Rp500 ribu, biaya Rp2.500 | Tujuan bertambah Rp500 ribu, total turun Rp2.500, satu biaya |
| AC04 | Pinjam Rp900 ribu dengan tagihan Rp1 juta, lalu catat utang lama Rp200 ribu | Kas naik Rp900 ribu, pendapatan nol, kewajiban Rp1,2 juta |
| AC05 | PayLater Rp1,2 juta tenor 3, bayar Rp400 ribu | Awalnya kas tetap, lalu turun Rp400 ribu, sisa Rp800 ribu, progres 1/3 |
| AC06 | Lanjut AC05, bayar Rp500 ribu, hapus pembayaran itu lalu lunasi | Sisa Rp300 ribu lalu Rp800 ribu lalu nol, tidak ada transaksi ganda |
| AC07 | Rp100.000 mulai 31 Januari 2028 tenor 3 | Rp33.333, Rp33.333, Rp33.334 pada 31 Jan, 29 Feb, 31 Mar |
| AC08 | Buka H-3, hari H, H+1, lalu bayar lunas | Segera, hari ini, terlambat, lalu tanpa peringatan |
| AC09 | Tagihan Januari dibayar Desember, pindah periode | Kas keluar Desember, jadwal Januari, saldo aktual tetap saat berpindah |
| AC10 | Simpan dua kali atau dua tab melunasi sisa yang sama | Satu pembayaran efektif, tidak ada kelebihan bayar |
| AC11 | Backup dan restore ke profil kosong, coba file rusak dan putuskan proses tulis | Data valid identik, kegagalan mempertahankan data lama |
| AC12 | Instal, tutup, buka offline, catat, refresh lalu update PWA | Catatan tetap ada, formulir belum disimpan tidak hilang karena update |
| AC13 | Arsip kategori, cari transaksi lama dan ekspor hasil filter | Referensi lama terbaca dan CSV sesuai filter |
| AC14 | Aktifkan privasi dan navigasi keyboard di layar kecil | Semua nominal tersamarkan termasuk grafik dan label aksesibel, aksi tetap terjangkau |
| AC15 | Simulasikan kuota penuh atau migrasi gagal | Tidak ada sukses palsu atau reset, data lama tetap utuh |
| AC16 | Catat awal ANTAM 1 g, beli ANTAM 0,125 g pada Rp2.000.000/g lalu jual 0,025 g pada Rp2.100.000/g | Sisa 1,1 g, kas turun bersih Rp197.500, pendapatan dan belanja tetap |
| AC17 | Jual UBS tanpa saldo UBS, hapus pembelian yang sudah dijual atau majukan penjualan sebelum pembelian | Semua ditolak, gram dan kas tetap |
| AC18 | Beli 0.0001 g pada Rp2.005.000/g, coba 0,00001 g, lalu restore backup | Total Rp201, presisi berlebih ditolak, gram per merek dan kas identik setelah restore |
| AC19 | Beli 2 g pada Rp1.500.000/g dan 3 g pada Rp2.000.000/g satu merek, buyback Rp2.204.000/g | Modal Rp9.000.000, rata-rata Rp1.800.000/g, estimasi Rp11.020.000, potensi +Rp2.020.000 atau +22,44% |
| AC20 | Lanjut AC19, jual 1 g seharga Rp2.100.000 lalu ubah buyback menjadi Rp1.700.000/g | Modal Rp7.200.000, laba terealisasi Rp300.000, rugi potensial Rp400.000. Perubahan acuan tidak memutasi kas |
| AC21 | Sumber terlambat lalu valid saat retry, kirim duplikat, respons rusak dan buka offline empat hari kemudian | Satu titik per tanggal dan merek, harga valid tetap ada dengan tanggal asli dan peringatan kedaluwarsa |
| AC22 | Dua merek, hanya satu memiliki harga. Tambah acuan manual untuk merek kedua lalu terima harga otomatis tanggal sama | Subtotal berlabel 1 dari 2, lalu total lengkap, harga otomatis menggantikan acuan manual tanpa mengubah transaksi |
| AC23 | Restore saldo awal tanpa modal, jual habis lalu beli kembali | Valuasi tersedia jika ada harga, hasil penjualan lama tidak diketahui, pembelian baru memiliki modal sendiri |
| AC24 | Profil baru offline tanpa cache, lalu buka online dan periksa jaringan serta grafik | Gram tetap terlihat tanpa estimasi palsu, permintaan publik tanpa data pribadi, tanggal tanpa harga tetap kosong |

## 7. Pengembangan berikutnya

Lihat [PLANNING.md](PLANNING.md) untuk urutan PR dan rilis. Usulan cloud memakai Supabase Auth dan PostgreSQL. Sebelum mengaktifkan sinkronisasi, tentukan kepemilikan data, isolasi per pengguna dengan RLS, antrean offline, penanda penghapusan, konflik edit, migrasi dari perangkat, logout dan pemulihan. Wajib ada uji dua pengguna dan dua perangkat sebelum rilis fitur tersebut.
