# AGENTS.md — Panduan Kerja AI Agent (Kasflow)

Dokumen ini adalah sumber aturan operasional utama untuk AI Agent saat membaca kode, merencanakan, mengimplementasikan fitur, melakukan *code review*, dan menyusun Pull Request di repositori **Kasflow**.

## 1. Sumber Kebenaran (Source of Truth)

Sebelum menulis atau mengubah kode, wajib rujuk dokumen berikut tanpa mengarang spesifikasi baru:
- **`README.md`**: Gambaran umum proyek, cara menjalankan aplikasi, dan skrip pengembangan utama.
- **`spec.md`**: Spesifikasi domain bisnis, aturan akuntansi/keuangan *local-first* (kas, transfer, utang/tagihan, jatuh tempo, buku besar emas/koreksi, rekonsiliasi, input nominal uang, dan zona waktu `Asia/Jakarta`).
- **`PLANNING.md`**: Tahapan fase pengembangan, *scope* per PR/fitur, batasan arsitektur, dan urutan pengerjaan.
- **`DESIGN.md`**: Prinsip UI/UX, tata letak responsif (Desktop & Mobile/HP), komponen tampilan, bahasa antarmuka (Bahasa Indonesia), mode privasi/nominal, serta standar aksesibilitas & fokus input.
- **`docs/local-database.md`**: Aturan penyimpanan lokal, skema data, migrasi, dan pemulihan/backup.
- **`.github/pull_request_template.md`**: Format wajib untuk setiap deskripsi Pull Request.

---

## 2. Arsitektur & Konvensi Kode Kasflow

- **Stack & Struktur Modul**: TypeScript + React + Vite, pengujian unit/integrasi dengan Vitest (`src/**/*.test.ts(x)`), dan pengujian ujung-ke-ujung dengan Playwright (`e2e/*.spec.ts`).
- **Pemisahan Domain (`src/`)**:
  - `src/domain/`: Logika murni bebas UI (`money`, `calendar`, `cash-flow`, `gold`, `installments`). Jangan bocorkan dependensi React/DOM ke sini.
  - `src/data/`: Akses database lokal, repositori, migrasi skema, dan penanganan *storage error*.
  - Fitur terisolasi di foldernya masing-masing: `accounts/`, `transactions/`, `liabilities/`, `gold/`, `history/`, `preferences/`.
- **Invarian Kritis**:
  - Gunakan utilitas presisi uang/emas di `src/domain/money.ts` dan `src/domain/gold.ts` (hindari aritmetika *floating-point* mentah untuk saldo/nominal).
  - Gunakan utilitas tanggal zona waktu Jakarta (`src/domain/calendar.ts` & `src/useJakartaToday.ts`) untuk perhitungan hari dan jatuh tempo.
  - Pertahankan perilaku kursor/seleksi pada input nominal (`useBeforeInputSelection`, `useCaretRestore`, `useCommitFocus`).
  - Seluruh teks antarmuka pengguna menggunakan Bahasa Indonesia yang konsisten dengan `DESIGN.md` dan `spec.md`.

---

## 3. Aturan Keringkasan: Implementasi (Concise Implementation)

Agent **wajib tetap ringkas, fokus, dan hemat token/baris** selama bekerja:

1. ** Tanpa Penjelasan Bertele-tele**:
   - Jangan mengulang isi permintaan pengguna atau menyalin ulang isi `spec.md` / `PLANNING.md` di percakapan.
   - Sampaikan rencana kerja maksimal dalam 3–5 poin pendek sebelum eksekusi, atau langsung eksekusi jika tugas sudah jelas.
2. **Perubahan Minimal & Terarah (Surgical Diffs)**:
   - Hanya ubah file yang berkaitan langsung dengan *scope* tugas/PR saat ini sesuai `PLANNING.md`.
   - Dilarang melakukan *refactoring* kosmetik, mengganti nama variabel massal, atau menambah abstraksi/*helper* untuk pemakaian satu kali (*no premature abstraction*).
   - Jangan tambahkan komentar kode yang menjelaskan hal yang sudah jelas dari nama fungsi/tipe; tulis komentar hanya untuk alasan bisnis/*edge-case* non-trivial.
3. **Laporan Hasil Implementasi**:
   - Setelah selesai, laporkan hanya: daftar file utama yang diubah (1 kalimat per grup) dan status hasil verifikasi/tes.

---

## 4. Aturan Keringkasan: Code Review (Concise Code Review)

Saat diminta melakukan *review* perubahan kode atau PR:

1. **Hanya Laporkan Temuan Bermakna (High-Signal Only)**:
   - Fokus pada: pelanggaran `spec.md`/`DESIGN.md`, *bug* saldo/rekonsiliasi/kas negatif, *race condition* atau *stale state*, kegagalan migrasi database lokal, regresi aksesibilitas/input fokus, dan celah pengujian.
   - Abaikan selera gaya penulisan yang sudah ditangani Prettier/ESLint.
2. **Format Temuan Padat**:
   - Kelompokkan berdasarkan tingkat keparahan: `[P1 - Kritis]`, `[P2 - Penting]`, `[P3 - Minor]`.
   - Format wajib per poin (maksimal 3 baris per temuan):
     `- **[Level]** \`path/file.ts:baris\` — Masalah singkat & dampaknya. Solusi konkret.`
3. **Tanpa Basa-basi**:
   - Jangan beri pujian panjang atau merangkum ulang seluruh isi PR jika tidak diminta. Jika tidak ada masalah, cukup tulis: `Tidak ditemukan isu fungsional atau pelanggaran spec/desain.` diikuti status pemeriksaan tes.

---

## 5. Verifikasi Wajib Sebelum PR

Jalankan pemeriksaan yang relevan dan pastikan lulus semua sebelum menyatakan pekerjaan selesai:
- Format & Lint kode (ESLint / Prettier sesuai skrip `package.json`).
- Validasi dokumentasi Markdown: `python3 scripts/check_markdown.py` (dan tes skripnya bila mengubah aturan dokumen).
- Typecheck & Unit/Integration Test: jalankan `vitest` pada modul terdampak (dan *full suite* sebelum PR).
- E2E Test: jalankan spesifikasi Playwright terkait melalui `scripts/test-e2e.mjs` / `npx playwright test` untuk perubahan alur UI (sertakan tangkapan layar *desktop* & *HP* di `docs/review/<nama-fitur-atau-pr>/` bila dipersyaratkan oleh `DESIGN.md` / `PLANNING.md`).

---

## 6. Aturan Pull Request (`pull_request_template.md`)

Setiap pembuatan atau pembaruan Pull Request **wajib** mengikuti struktur `.github/pull_request_template.md` di repositori tanpa menghapus bagian wajibnya, serta ditulis secara padat (poin-poin singkat, bukan paragraf panjang):

1. **Judul PR**: Singkat, jelas, mencerminkan *scope* fitur/perbaikan sesuai `PLANNING.md`.
2. **Isi Deskripsi PR (Mengikuti `.github/pull_request_template.md`)**:
   - Baca `.github/pull_request_template.md` secara langsung sebelum menyusun deskripsi PR agar seluruh *heading* dan *checklist* sesuai 1:1 dengan template terbaru di repo.
   - **Ringkasan / Tujuan**: 1–3 poin apa yang berubah dan referensi bagian terkait di `spec.md` / `PLANNING.md` / `DESIGN.md`.
   - **Perubahan Utama**: Daftar ringkas modul/perilaku yang ditambah atau diperbaiki.
   - **Verifikasi & Pengujian**: Daftar perintah tes yang benar-benar telah dijalankan beserta hasilnya (unit, integrasi, E2E, `check_markdown.py`).
   - **Bukti Visual (UI Changes)**: Tautkan tangkapan layar tampilan **Desktop** dan **Mobile/HP** (mis. dari `docs/review/...`) jika PR menyentuh antarmuka pengguna.
   - **Checklist PR**: Centang (`[x]`) hanya item pada `.github/pull_request_template.md` yang benar-benar sudah diverifikasi selesai.