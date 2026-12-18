# Penyimpanan lokal versi 1

Aplikasi membuka database IndexedDB `kasflow` melalui repository. Pembacaan profil mengambil setelan, rekening, mutasi, kategori, kewajiban, cicilan, dan pembayaran dalam satu snapshot. Profil kosong baru dibuat setelah tombol **Mulai mencatat** dikirim. Jika pembacaan gagal, gunakan **Coba lagi** dari pesan di aplikasi.

## Kontrak repository

- `get` dan `list` memvalidasi record sebelum mengembalikannya, sedangkan `observe` mengirim daftar terbaru dan mengembalikan fungsi untuk berhenti berlangganan.
- `commit(operationId, changes)` menerapkan perubahan berurutan dalam satu transaksi. Buat satu UUID per aksi pengguna, simpan selama retry, dan pakai UUID baru untuk aksi baru. Retry atas aksi yang sudah commit mengembalikan `already-committed`. Store internal `operations` hanya menyimpan ID dan waktu commit. Store tersebut bukan data ekspor.
- Record baru mulai dengan revision 1. Update membawa nilai lengkap dan revision yang dibaca form. Update dan delete memeriksa revision dalam transaksi yang sama dengan penulisan. Update mempertahankan waktu pembuatan, mengisi waktu pembaruan, dan menaikkan revision.
- `commitWith` memberi akses baca selama transaksi tulis sebelum menentukan perubahan. Deklarasikan store yang dibaca dan ditulis dari awal. Callback hanya menunggu operasi repository yang ikut transaksi. Arsip rekening memakai indeks rekening asal dan tujuan untuk menghitung ulang saldo sebelum menyimpan.
- Nilai opsional disimpan sebagai `null`. IndexedDB tidak memasukkan `null` ke indeks, jadi filter nilai kosong harus membaca record dan membandingkan field tersebut. Store `settings` mempertahankan ID UUID dengan indeks unik `scope` untuk satu record lokal.
- Onboarding membuat setelan, rekening pertama, dan kategori bawaan dalam satu commit. Rekening arsip tetap tersimpan beserta riwayatnya. Koreksi memeriksa revision dan memastikan saldo yang dikonfirmasi masih cocok dengan hasil hitung terbaru.
- Pencatatan kewajiban (utang/PayLater) membuat kontrak, jadwal cicilan, dan pencairan `loan_in` dalam satu commitWith; utang lama dan PayLater tidak membuat mutasi kas. Edit dan hapus kontrak membaca ulang kontrak, jadwal, pencairan, dan pembayaran dalam transaksi tulis yang sama, menolak struktur yang sudah memiliki pembayaran, dan membalik pencairan tanpa transaksi kompensasi.
- Pembayaran tagihan menyimpan satu transaksi `repayment` dan satu record `payments` secara atomik. Alokasi pembayaran ke cicilan selalu dihitung ulang dari kontrak, jadwal, dan seluruh repayment terkait (terurut tanggal, createdAt, lalu ID); tidak ada angka alokasi yang disimpan. Nominal, rekening, dan tanggal pembayaran berasal dari transaksi `repayment`.
- Status pembayaran, progres, urgensi jatuh tempo (Lewat tempo/Hari ini/Segera/Terjadwal/Tanpa tempo), dan urutan prioritas daftar tagihan juga merupakan nilai turunan dari hasil alokasi dan tanggal bisnis Asia/Jakarta (`useJakartaToday`); tidak disimpan sebagai field di database.

## Versi dan pengujian pemulihan

Versi 2 menambahkan `goldOpenings` dengan merek unik dan indeks `gold.brand` pada transaksi. Versi 3 menambahkan store publik `goldPriceCache` dengan kunci gabungan `[brand+publishedDate]`; store ini bukan bagian `StoreName`, data pribadi, operasi keuangan, atau backup, sehingga dapat dibangun ulang dari berkas publik. Versi 1 tetap menjadi sumber fixture sintetis untuk pengujian upgrade. Tes migrasi memeriksa bahwa kegagalan upgrade meninggalkan record dan versi lama utuh, lalu pemulihan dapat dijalankan tanpa reset. Uji kuota menyuntikkan galat pada jalur tulis IndexedDB untuk memeriksa rollback tanpa memenuhi disk pengguna.
