# Penyimpanan lokal versi 1

Aplikasi membuka database IndexedDB `kasflow` melalui repository. Pembacaan pertama memeriksa store `settings` tanpa membuat rekening atau mengisi saldo. Jika gagal, pengguna dapat mencoba lagi dari pesan di aplikasi. Repository tidak memiliki jalur reset otomatis.

## Kontrak repository

- `get` dan `list` memvalidasi record sebelum mengembalikannya, sedangkan `observe` mengirim daftar terbaru dan mengembalikan fungsi untuk berhenti berlangganan.
- `commit(operationId, changes)` menerapkan perubahan berurutan dalam satu transaksi. Buat satu UUID per aksi pengguna, simpan selama retry, dan pakai UUID baru untuk aksi baru. Retry atas aksi yang sudah commit mengembalikan `already-committed`. Store internal `operations` hanya menyimpan ID dan waktu commit. Store tersebut bukan data ekspor.
- Record baru mulai dengan revision 1. Update membawa nilai lengkap dan revision yang dibaca form. Update dan delete memeriksa revision dalam transaksi yang sama dengan penulisan. Update mempertahankan waktu pembuatan, mengisi waktu pembaruan, dan menaikkan revision.
- Nilai opsional disimpan sebagai `null`. IndexedDB tidak memasukkan `null` ke indeks, jadi filter nilai kosong harus membaca record dan membandingkan field tersebut. Store `settings` mempertahankan ID UUID dengan indeks unik `scope` untuk satu record lokal.
- Untuk aset dan aturan bisnis yang masuk di PR berikutnya, repository ini menyediakan validasi bentuk record, keunikan indeks, revision, dan rollback atomik. Relasi bisnis, perhitungan keuangan, serta alur input belum dihubungkan.

## Versi dan pengujian pemulihan

Store emas akan ditambahkan melalui migrasi PR-13 dan PR-15 sesuai [PLANNING.md](../PLANNING.md). Versi 1 menjadi sumber fixture sintetis untuk pengujian itu. Tes PR-04 mencoba upgrade ke versi 2 khusus tes dan memeriksa bahwa kegagalan meninggalkan record dan versi lama utuh. Uji kuota menyuntikkan galat pada jalur tulis IndexedDB untuk memeriksa rollback tanpa memenuhi disk pengguna.
