# Panduan Pengujian Manual — Fase 12 Akuntansi, Buku Besar & Pencocokan Tagihan

Jalankan skenario **berurutan**, karena angka di setiap langkah bergantung pada langkah sebelumnya.

Angka yang diharapkan mengasumsikan buku besar perusahaan **HQ** masih kosong. Kondisi ini benar untuk database dev saat fase ini selesai. Jika Anda sudah memposting faktur atau pembayaran (misalnya dari panduan Fase 11), bandingkan **selisih** sebelum dan sesudah setiap langkah, bukan angka absolutnya.

Tanggal memakai Oktober 2026. Sesuaikan jika Anda menguji di bulan lain, tetapi tetap dalam satu bulan yang sama.

---

## 0. Persiapan

1. Pastikan PostgreSQL berjalan.
2. Di root proyek, jalankan:
   ```bash
   pnpm build:manifest
   pnpm db:generate
   ```
   Skema sudah di-push ke `nusa_erp` (hanya penambahan tabel/kolom; data lama tidak berubah).
3. **Restart** `pnpm dev:api`. Bootstrap akan mendaftarkan izin Accounting dan memasang modulnya. Lalu jalankan `pnpm dev:web`.
4. Login sebagai **admin@nusa.erp / Admin123!** (perusahaan HQ).
5. Buka App Launcher → **Accounting**.

**Hasil yang diharapkan:**
- Pill navigasi muncul: Overview, Chart of Accounts, Journal Entries, General Ledger, Bank & Cash, Reconciliation, Bill Matching, Financial Reports, Accounting Periods, Configuration.
- Tidak ada sidebar permanen.
- Overview menampilkan 9 kotak angka. Semua bernilai 0 / Rp 0, tanpa peringatan "tidak seimbang".

---

## 1. Bagan Akun

1. Buka **Chart of Accounts**.

**Hasil yang diharapkan:**
- Ada 8 akun sistem, yaitu 1010, 1020, 1100, 1300, 2100, 2200, 4100, dan 5100.
- Kolom Keterangan menandai 1100, 2100, dan 2200 sebagai **akun kontrol**, serta 1010 dan 1020 **dapat direkonsiliasi**.

2. Klik **Tambah Bagan Awal**.

**Hasil yang diharapkan:** pesan "17 akun ditambahkan (1200, 1400, …)". Akun 3900 Ekuitas Saldo Awal, 6200 Beban Sewa, dan 6800 Beban Administrasi Bank sekarang ada.

3. Klik **Tambah Bagan Awal** sekali lagi.

**Hasil yang diharapkan:** "Semua akun bagan awal sudah ada. Tidak ada yang diubah."

4. Klik **Akun Baru**. Isi Kode `6200`, Nama `Coba duplikat`, Tipe Beban, lalu **Simpan**.

**Hasil yang diharapkan:** error "Kode akun 6200 sudah digunakan".

5. Ubah Kode menjadi `6210`, Nama `Sewa Gudang`, dan Akun induk **6200 Beban Sewa**, lalu **Simpan**.

**Hasil yang diharapkan:** halaman detail akun 6210 terbuka sebagai tab. Faktanya menampilkan Akun induk 6200, dan di daftar akun muncul "induk 6200".

6. Buka akun **1100 Piutang Usaha** → **Edit**.

**Hasil yang diharapkan:**
- Ada info bahwa kode dan tipe akun sistem tidak dapat diubah. Field Kode dan Tipe dinonaktifkan.
- Di halaman detail, tombol **Arsipkan** tidak muncul untuk akun sistem.

7. Buka akun 6210 → **Arsipkan** → konfirmasi.

**Hasil yang diharapkan:** status akun menjadi Diarsipkan dan muncul di filter **Diarsipkan**. Klik **Aktifkan kembali**.

---

## 2. Jurnal Manual: Saldo Awal

1. Buka **Journal Entries** → **Jurnal Baru**.
2. Jurnal: `MISC · Umum`. Tanggal: `2026-10-01`. Referensi: `Saldo awal rekening bank`.
3. Baris 1: Akun **1020 Bank**, Keterangan `Saldo awal`, Debit `10000000`.
4. Baris 2: Akun **3900 Ekuitas Saldo Awal**, Keterangan `Saldo awal`, Kredit `9000000`.

**Hasil yang diharapkan:**
- Teks merah: "Selisih Rp 1.000.000 di sisi debit…".
- Daftar akun **tidak** berisi 1100, 2100, atau 2200, karena akun kontrol hanya diisi dokumen.

5. Klik **Simpan Draf**.

**Hasil yang diharapkan:**
- Detail jurnal terbuka dengan status **Draf** dan peringatan "belum seimbang".
- Tombol **Posting** dinonaktifkan.
- Bagian Jurnal (buku besar) belum tampil.

6. Klik **Edit**, ubah kredit menjadi `10000000`, lalu **Simpan Draf**.
7. Klik **Posting** → **Ya, posting**.

**Hasil yang diharapkan:**
- Nomor jurnal muncul dan status **Diposting**.
- Bagian Jurnal menampilkan Debit 1020 Rp 10.000.000 dan Kredit 3900 Rp 10.000.000, dengan label "Total (seimbang)".
- Tombol Edit hilang.

---

## 3. Jurnal Manual: Beban Sewa

1. Buat Jurnal Baru di jurnal `BNK` (Bank), tanggal `2026-10-05`, referensi `Sewa kantor Oktober`.
2. Isi Debit **6200 Beban Sewa** `2500000` dan Kredit **1020 Bank** `2500000`.
3. **Simpan Draf** → **Posting**.

**Hasil yang diharapkan:** status Diposting. Overview: Kas & bank **Rp 7.500.000**, Beban bulan ini **Rp 2.500.000**.

---

## 4. Buku Besar

1. Buka **General Ledger**. Pilih akun **1020 Bank**, Dari `2026-10-01`, dan Sampai hari ini.

**Hasil yang diharapkan:**
- Saldo awal Rp 0, Debit periode Rp 10.000.000, Kredit periode Rp 2.500.000, Saldo akhir **Rp 7.500.000**.
- Dua baris dengan saldo berjalan 10.000.000 lalu 7.500.000.

2. Ubah **Dari** menjadi `2026-10-02`.

**Hasil yang diharapkan:** Saldo awal **Rp 10.000.000**. Hanya baris sewa yang tersisa di periode, dan saldo akhir tetap Rp 7.500.000.

3. Klik baris sewa.

**Hasil yang diharapkan:** jurnal manual sumbernya terbuka di tab baru.

---

## 5. Laporan Keuangan

1. Buka **Financial Reports** (default: **Neraca Saldo**). Isi Dari `2026-10-01`.

**Hasil yang diharapkan:**
- Baris 1020, 3900, dan 6200 terisi.
- Total debit = total kredit pada kolom Mutasi (Rp 12.500.000) dan Saldo akhir (Rp 10.000.000), dengan label "(seimbang)".

2. Pilih **Laba Rugi**, Dari `2026-10-01`. Centang **Bandingkan dengan periode sebelumnya**.

**Hasil yang diharapkan:**
- Beban Operasional berisi 6200 Rp 2.500.000.
- Pendapatan "Tidak ada".
- **Rugi bersih Rp −2.500.000**.
- Kolom pembanding (September) bernilai 0.

3. Pilih **Neraca**, per hari ini.

**Hasil yang diharapkan:**
- Total aset **Rp 7.500.000**.
- Ekuitas: 3900 Rp 10.000.000 dan "Laba (rugi) berjalan" Rp −2.500.000.
- Total liabilitas & ekuitas Rp 7.500.000, tanpa peringatan tidak seimbang.

4. Klik baris akun di laporan mana pun.

**Hasil yang diharapkan:** buku besar akun tersebut terbuka dengan rentang tanggal laporan.

---

## 6. Mutasi Bank

1. Buka **Bank & Cash**. Pilih jurnal **BNK · Bank (1020)**.
2. Di **Catat mutasi**, isi 3 baris (klik **Tambah baris** untuk baris berikutnya):

   | Tanggal | Keterangan | ID baris bank | Nominal |
   |---|---|---|---|
   | 2026-10-01 | Setoran modal | BCA-001 | `10000000` |
   | 2026-10-05 | Bayar sewa | BCA-002 | `-2500000` |
   | 2026-10-06 | Biaya administrasi | BCA-003 | `-15000` |

3. Klik **Simpan mutasi**.

**Hasil yang diharapkan:** "3 baris mutasi dicatat". Ketiganya berstatus **Belum cocok**, dan Overview menampilkan Mutasi bank belum cocok = 3.

4. Catat lagi satu baris dengan ID `BCA-001`.

**Hasil yang diharapkan:** ditolak sebagai duplikat ID bank.

5. Catat baris `2026-10-06`, `Biaya administrasi`, `-15000` **tanpa** ID.

**Hasil yang diharapkan:** tersimpan dengan peringatan "1 baris mirip dengan mutasi yang sudah ada". Hapus baris itu dengan ikon tempat sampah.

---

## 7. Rekonsiliasi

1. Buka **Reconciliation** (atau klik baris mutasi di Bank & Cash).
2. Pilih **Setoran modal**.

**Hasil yang diharapkan:** kandidat jurnal saldo awal muncul dengan penanda **nominal sama**. Jurnal sewa (arah keluar) tidak muncul.

3. Klik **Cocokkan**.

**Hasil yang diharapkan:** baris berstatus **Cocok** dan hilang dari filter "Perlu dicocokkan".

4. Pilih **Bayar sewa**. Ubah nominal kandidat menjadi `1000000`, lalu **Cocokkan**.

**Hasil yang diharapkan:** status **Sebagian** dengan sisa Rp 1.500.000.

5. Isi `2000000` lalu **Cocokkan**.

**Hasil yang diharapkan:** ditolak karena melebihi sisa.

6. Isi `1500000` lalu **Cocokkan**.

**Hasil yang diharapkan:** status **Cocok** dengan dua pencocokan tercatat.

7. Pilih **Biaya administrasi**.

**Hasil yang diharapkan:** "Tidak ada jurnal kandidat".

8. Buat jurnal manual di jurnal **BNK**, tanggal `2026-10-06`, Debit **6800 Beban Administrasi Bank** `15000`, Kredit **1020 Bank** `15000`, lalu posting. Kembali ke Reconciliation dan pilih ulang baris tersebut.

**Hasil yang diharapkan:** kandidat muncul dengan penanda nominal sama. Cocokkan.

---

## 8. Pembalikan Jurnal

1. Buka jurnal **Sewa kantor Oktober** → **Balik Jurnal**. Isi alasan `Salah periode` → **Balik jurnal**.

**Hasil yang diharapkan:** error "Jurnal ini sudah direkonsiliasi dengan mutasi bank. Batalkan pencocokan terlebih dahulu."

2. Di Reconciliation, pilih filter **Sudah cocok** → **Bayar sewa** → klik **Lepas** pada kedua pencocokan.

**Hasil yang diharapkan:** baris kembali **Belum cocok**.

3. Ulangi **Balik Jurnal** dengan alasan yang sama.

**Hasil yang diharapkan:**
- Status **Dibalik** dengan info tanggal dan alasan.
- Bagian Jurnal menampilkan jurnal asli ("Sudah dibalik") dan jurnal pembalik bertanggal hari ini.
- Tombol Balik Jurnal hilang.

4. Buka Laba Rugi dari `2026-10-01` sampai hari ini.

**Hasil yang diharapkan:** akun 6200 tidak tampil lagi (jurnal dan pembaliknya saling meniadakan; baris bernilai nol disembunyikan). Hanya beban 6800 Rp 15.000 yang tersisa.

---

## 9. Periode Akuntansi

1. Buka **Accounting Periods**. Tambah periode `September 2026`, `2026-09-01` – `2026-09-30`.
2. Tambah periode yang tumpang tindih: `2026-09-15` – `2026-10-15`.

**Hasil yang diharapkan:** ditolak karena tumpang tindih.

3. Pada September 2026 klik **Kunci** → **Kunci periode**.

**Hasil yang diharapkan:** status **Terkunci**, dan nama Anda serta tanggal tercatat di kolom Dikunci.

4. Buat jurnal manual bertanggal `2026-09-15` (Debit 6200 / Kredit 1020, `100000`), simpan draf, lalu **Posting**.

**Hasil yang diharapkan:** ditolak dengan pesan periode terkunci. Draf tetap Draf.

5. Di **Invoicing**, buat faktur pelanggan bertanggal `2026-09-15`, lalu Posting.

**Hasil yang diharapkan:** ditolak dengan pesan yang sama, karena kunci periode berlaku untuk semua modul.

6. Kembali ke Periods → **Buka kunci**. Isi alasan `abc` → konfirmasi.

**Hasil yang diharapkan:** tidak diproses (minimal 5 karakter).

7. Isi `Koreksi faktur September` → **Buka kunci**.

**Hasil yang diharapkan:** status **Terbuka**. Batalkan draf jurnal dan faktur percobaan tadi.

---

## 10. Pencocokan Tiga Arah (butuh Purchase dan Inventory)

1. Di **Purchase**, buat pesanan pembelian untuk vendor mana pun. Isi produk bertipe **Barang** dengan Kuantitas `10` dan harga `100000`, lalu **Konfirmasi**.

**Hasil yang diharapkan:** di Smart Buttons PO muncul **Pencocokan: Belum ditagih** dengan angka 0, dalam keadaan nonaktif karena belum ada tagihan.

2. Buka Smart Button **Penerimaan** → validasi penerimaan dengan kuantitas selesai `4`. Backorder 6 dibuat.
3. Kembali ke PO → **Buat Tagihan** dengan dasar **Kuantitas dipesan**.

**Hasil yang diharapkan:**
- Draf tagihan berisi 10 unit.
- Smart Buttons tagihan menampilkan **Penerimaan** dan **Diblokir: 1 baris**.

4. Klik **Posting** pada tagihan.

**Hasil yang diharapkan:** ditolak: "…pencocokan tiga arah belum sesuai… Tinjau di Accounting › Bill Matching."

5. Klik Smart Button pencocokan.

**Hasil yang diharapkan:** Bill Matching terbuka dengan tagihan terpilih. Baris barang menunjukkan Dipesan 10, Diterima 4, Tagihan ini 10, dan Hasil **Selisih kuantitas**, beserta alasannya.

6. Edit tagihan: Kuantitas `4`, Harga `102000`. Simpan, lalu buka lagi pencocokannya.

**Hasil yang diharapkan:** **Selisih harga** (harga tagihan berwarna merah).

7. Klik **Setujui pengecualian**. Isi alasan `Kenaikan harga bahan baku disetujui direksi` → **Setujui**.

**Hasil yang diharapkan:** baris menampilkan "Disetujui … pada …" dan tagihan tidak lagi memblokir.

8. Posting tagihan.

**Hasil yang diharapkan:** berhasil.

9. Validasi backorder penerimaan (6 unit). Buat tagihan kedua dari PO dengan dasar **Kuantitas yang sudah diterima (Inventory)**.

**Hasil yang diharapkan:**
- Pencocokan menunjukkan Ditagih lain 4, Tagihan ini 6, Diterima 10, dan Hasil **Sesuai**.
- Posting tagihan kedua berhasil.

10. Buka PO.

**Hasil yang diharapkan:** Smart Button **Pencocokan: Sesuai** dengan angka 2. Klik untuk melihat ringkasan PO (Dipesan 10, Diterima 10, Ditagih 10) beserta kedua tagihan.

11. Buka dokumen penerimaan.

**Hasil yang diharapkan:** Smart Button **Tagihan Vendor** dengan angka 2.

12. (Opsional) Di **Configuration**, set Toleransi harga `5` → **Simpan kebijakan**. Ulangi langkah 3–6 pada PO baru.

**Hasil yang diharapkan:** harga +2% kini dinilai **Sesuai** tanpa persetujuan.

---

## 11. Konfigurasi Jurnal

1. Buka **Configuration**.

**Hasil yang diharapkan:**
- Sakelar aktif untuk INV, BILL, dan MISC dinonaktifkan ("Jurnal sistem selalu aktif").
- Akun kas/bank hanya ada untuk jurnal kas/bank.

2. Klik nama jurnal **MISC**, ganti menjadi `Umum & Penyesuaian`, lalu **Simpan**.

**Hasil yang diharapkan:** nama berubah.

---

## 12. Hak Akses, Perusahaan & Modul

1. Logout. Login sebagai **staff@nusa.erp / Staff123!** (JKT01). Buka Accounting.

**Hasil yang diharapkan:**
- Navigasi **Reconciliation** dan **Financial Reports** tidak muncul.
- Staff dapat membuat draf jurnal, tetapi tombol **Posting** dan **Balik Jurnal** tidak muncul.
- Tombol **Akun Baru** tidak ada.

2. Login kembali sebagai admin dan beralih ke perusahaan **JKT01**.

**Hasil yang diharapkan:** bagan akun, jurnal, dan mutasi bank milik JKT01 terpisah. Data HQ di atas tidak terlihat.

3. Buka **Modules** → nonaktifkan **Accounting**.

**Hasil yang diharapkan:**
- Navigasi Accounting hilang.
- Smart Button pencocokan hilang dari PO dan tagihan.
- Tagihan vendor yang tidak cocok dapat diposting tanpa blokir.
- Menonaktifkan **Invoicing** ditolak selama Accounting aktif.

4. Aktifkan kembali **Accounting**.

---

## Ringkasan Checklist

- [ ] Bagan awal hanya menambah kode yang belum ada; duplikat kode ditolak; akun sistem terkunci.
- [ ] Draf tidak berdampak; jurnal tidak seimbang tidak dapat diposting; akun kontrol tidak tersedia di jurnal manual.
- [ ] Buku besar: saldo awal, mutasi, saldo berjalan, dan saldo akhir benar; baris membuka dokumen sumber.
- [ ] Neraca saldo seimbang; laba rugi dan neraca sesuai jurnal; neraca seimbang dengan laba berjalan.
- [ ] Mutasi bank: duplikat ID ditolak, mirip diberi peringatan, yang belum dicocokkan dapat dihapus.
- [ ] Rekonsiliasi: cocok penuh, sebagian, kelebihan ditolak, lepas pencocokan.
- [ ] Pembalikan diblokir saat sudah direkonsiliasi; pembalikan membuat jurnal cermin.
- [ ] Periode terkunci menolak posting dari Accounting maupun Invoicing; buka kunci butuh alasan.
- [ ] Pencocokan tiga arah memblokir posting, persetujuan membuka blokir, tagihan bertahap dinilai kumulatif.
- [ ] Smart Buttons PO, tagihan vendor, dan penerimaan menampilkan data nyata.
- [ ] RBAC staff, isolasi perusahaan, dan modul nonaktif berfungsi.
