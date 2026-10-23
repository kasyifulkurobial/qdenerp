# Panduan Pengujian Manual — Fase 11 Invoicing, Tagihan Vendor & Pembayaran

Jalankan skenario **berurutan**, karena angka di setiap langkah bergantung pada langkah sebelumnya.
Di setiap langkah posting, buka bagian **Jurnal** di bawah dokumen untuk memastikan debit = kredit.

---

## 0. Persiapan

1. Pastikan PostgreSQL berjalan.
2. Di root proyek, jalankan:
   ```bash
   pnpm build:manifest
   pnpm db:push
   pnpm db:generate
   ```
3. **Restart** `pnpm dev:api` agar izin Invoicing terdaftar dan modulnya terpasang otomatis. Lalu jalankan `pnpm dev:web`.
4. Login sebagai **admin@nusa.erp / Admin123!** (perusahaan HQ).
5. Buka App Launcher → **Invoicing**.

**Hasil yang diharapkan:** pill navigasi Overview, Customer Invoices, Vendor Bills, Payments, Credit Notes, Reporting, dan Configuration muncul.

---

## 1. Konfigurasi Dasar

1. Buka **Configuration**.

**Hasil yang diharapkan:**
- Ada 8 akun: 1010 Kas, 1020 Bank, 1100 Piutang Usaha, 1300 Pembelian Persediaan (Belum Dinilai), 2100 Utang Usaha, 2200 Uang Muka Pelanggan, 4100 Pendapatan Penjualan, 5100 Beban Pembelian.
- Ada 4 jurnal: INV, BILL, CSH, BNK. Semua saldo 0.

2. Klik baris akun **1020 Bank**, ganti namanya menjadi `Bank BCA`, lalu **Simpan**.
3. Pada **Tambah jurnal kas/bank**, isi Kode `MDR`, Nama `Bank Mandiri`, Tipe Bank, Kode akun `1021`, lalu **Tambah Jurnal**.

**Hasil yang diharapkan:** jurnal MDR dan akun 1021 baru muncul.

---

## 2. Faktur Pelanggan Manual

1. Buka **Customer Invoices** → **Faktur Baru**. Form terbuka sebagai tab penuh, bukan popup.
2. Isi Pelanggan `PT Maju Bersama`.
3. Baris 1: pilih produk **Kursi Kantor Ergonomis**. Satuan dan harga jual terisi otomatis. Isi Kuantitas `3`, Diskon `10`.
4. Baris 2: tanpa produk, Deskripsi `Ongkos kirim`, Kuantitas `1`, Harga `150000`.
5. Klik **Simpan Draf**.

**Hasil yang diharapkan:**
- Dokumen berstatus **Draf** dan belum memiliki nomor.
- Bagian Jurnal kosong ("Dokumen draf tidak memengaruhi buku besar").

6. Klik **Posting** → **Ya, posting**.

**Hasil yang diharapkan:**
- Nomor `INV/2026/00000x` muncul dan status **Diposting · Belum dibayar**.
- Jurnal berisi Debit **1100 Piutang Usaha** = total, dan Kredit **4100 Pendapatan** sebesar jumlah baris.
- Tombol Edit hilang (dokumen tidak dapat diubah).

7. Klik **PDF**.

**Hasil yang diharapkan:**
- PDF A4 dengan tanggal Indonesia dan format Rupiah.
- Baris *Sisa Tagihan* tampil.
- Ada catatan bahwa dokumen ini **bukan Faktur Pajak**.

---

## 3. Pembayaran Parsial & Pelunasan

1. Di faktur langkah 2, klik **Catat Pembayaran**.
2. Pilih jurnal **BNK**, isi Nominal `100000`, lalu **Catat Pembayaran**.

**Hasil yang diharapkan:**
- Status menjadi **Sebagian** dan Sisa berkurang 100.000.
- Smart Button **Pembayaran = 1**.

3. Buka Smart Button **Pembayaran**.

**Hasil yang diharapkan:**
- Detail `PAY/IN/…` dengan jurnal Debit 1020, Kredit 1100.
- Muncul label *belum direkonsiliasi bank*.

4. Kembali ke faktur. Coba catat pembayaran dengan nominal **lebih besar** dari sisa.

**Hasil yang diharapkan:** ditolak dengan pesan *melebihi sisa tagihan*.

5. Catat pembayaran sebesar sisa tagihan.

**Hasil yang diharapkan:** status **Lunas**.

---

## 4. Pembatalan Pembayaran

1. Buka pembayaran 100.000 dari langkah 3, lalu klik **Batalkan**, isi alasan, dan konfirmasi.

**Hasil yang diharapkan:**
- Status **Dibatalkan**.
- Jurnal kedua berlabel **Jurnal pembalik** muncul, dan jurnal asli berlabel *Sudah dibalik*.
- Faktur kembali **Sebagian** dengan sisa 100.000.

---

## 5. Nota Kredit

1. Di faktur langkah 2, klik **Buat Nota Kredit**. Form draf nota kredit terbuka.
2. Ubah harga baris Kursi menjadi `0`, sehingga hanya ongkos kirim yang dikreditkan. Klik **Simpan Draf**, lalu **Posting**.

**Hasil yang diharapkan:**
- Nomor `RINV/…`.
- Jurnal: Debit 4100, Kredit 1100.
- Faktur asal: sisa tagihan berkurang (sudah terlunasi oleh nota kredit). Smart Button **Nota Kredit = 1**.

3. Coba **Batalkan** faktur asal.

**Hasil yang diharapkan:** ditolak, karena faktur memiliki pembayaran atau nota kredit aktif.

---

## 6. Uang Muka & Faktur Final dari Sales Order

1. Buka **Sales** → buat penawaran untuk `PT Maju Bersama` dengan 1 baris **Jasa Instalasi Perangkat**, total misalnya **Rp 10.000.000** (atur kuantitas/harga). **Konfirmasi Pesanan**.
2. Di detail SO, klik **Buat Faktur** → pilih **Uang muka — persentase**, isi `30`, lalu **Buat Draf**.

**Hasil yang diharapkan:** draf faktur uang muka Rp 3.000.000 terbuka di form penuh.

3. Klik **Posting**.

**Hasil yang diharapkan:**
- Nomor `DP/…`.
- Jurnal: Debit 1100, Kredit **2200 Uang Muka Pelanggan**. **Bukan** pendapatan.
- Status **Belum dibayar**.

4. Catat pembayaran penuh untuk uang muka.
5. Kembali ke SO → **Buat Faktur** → **Uang muka — nominal tetap** `8000000` → **Buat Draf**.

**Hasil yang diharapkan:** ditolak, karena melebihi sisa nilai pesanan.

6. **Buat Faktur** → **Faktur reguler** → **Buat Draf**.

**Hasil yang diharapkan:**
- Baris jasa senilai 10.000.000 ditambah baris merah *Pengurangan uang muka DP/…* sebesar −3.000.000.
- Total 7.000.000.

7. **Posting**.

**Hasil yang diharapkan:**
- Jurnal: Debit 1100 = 7.000.000, Debit 2200 = 3.000.000, Kredit 4100 = 10.000.000.
- Pendapatan diakui satu kali, dan saldo 2200 kembali 0 (cek di **Configuration**).

8. Di SO, cek Smart Button **Faktur = 1** dan **Uang Muka = 1**. Coba **Buat Faktur** reguler lagi.

**Hasil yang diharapkan:** ditolak dengan pesan *seluruh baris pesanan sudah ditagih*.

---

## 7. Penagihan Berdasarkan Pengiriman (butuh Inventory)

1. Pastikan stok Kursi tersedia (lihat Panduan Fase 10).
2. Buat SO **Kursi 5**, lalu **Konfirmasi**. Pengiriman draf dibuat oleh Inventory.
3. Di SO, klik **Buat Faktur** → Reguler, Dasar penagihan **Kuantitas yang sudah dikirim**.

**Hasil yang diharapkan:** ditolak, karena belum ada barang yang dikirim.

4. Validasi pengiriman parsial **2** (Inventory › Deliveries), lalu ulangi langkah 3.

**Hasil yang diharapkan:** draf faktur berisi kuantitas **2**.

5. Ubah kuantitas menjadi 3 lalu **Posting**.

**Hasil yang diharapkan:** ditolak, karena posting memeriksa ulang kuantitas terkirim.

---

## 8. Tagihan Vendor dari Purchase Order

1. Buat PO **Kursi 10** untuk `PT Maju Bersama`, lalu **Konfirmasi**.
2. Di PO, klik **Buat Tagihan** → Dasar **Kuantitas yang sudah diterima** → **Buat Draf**.

**Hasil yang diharapkan:** ditolak jika belum ada barang yang diterima.

3. Validasi penerimaan **6** di Inventory, lalu ulangi langkah 2.

**Hasil yang diharapkan:** draf tagihan berisi **6**.

4. Isi **Nomor tagihan dari vendor** `INV-VND-001` → **Simpan Draf** → **Posting**.

**Hasil yang diharapkan:**
- Nomor `BILL/…`.
- Jurnal: Debit **1300** (barang, belum dinilai), Kredit 2100 Utang Usaha.
- Smart Button PO **Tagihan Vendor = 1** (menggantikan tombol nonaktif Fase 9).

5. Buat **Tagihan Baru** manual untuk vendor yang sama dengan referensi `inv-vnd-001`.

**Hasil yang diharapkan:** ditolak, karena referensi duplikat untuk vendor yang sama.

6. Buat tagihan manual dengan baris jasa (mis. *Jasa Instalasi*) lalu posting.

**Hasil yang diharapkan:** jurnal Debit **5100 Beban Pembelian**.

---

## 9. Pembayaran Banyak Dokumen

1. Buka **Payments** → **Pembayaran Baru**. Jenis **Pembayaran ke vendor**, Vendor `PT Maju Bersama`.

**Hasil yang diharapkan:** tagihan terbuka tampil.

2. Klik **Lunasi semua**, lalu klik tombol **Catat Rp …**.

**Hasil yang diharapkan:**
- Satu pembayaran `PAY/OUT/…` dengan beberapa alokasi.
- Jurnal: Debit 2100, Kredit 1020.
- Semua tagihan berstatus **Lunas**.

---

## 10. Laporan, Kontak & Overview

1. Buka **Reporting** → Piutang pelanggan / Utang vendor.

**Hasil yang diharapkan:** saldo per mitra sesuai sisa tagihan.

2. Buka **Contacts** → `PT Maju Bersama`.

**Hasil yang diharapkan:** Smart Button **Faktur (piutang …)**, **Tagihan**, dan **Pembayaran** dengan jumlah nyata.

3. Buka **Overview**.

**Hasil yang diharapkan:** piutang, utang, jatuh tempo, draf, dan pembayaran terbaru sesuai data.

---

## 11. Hak Akses & Modul

1. Login sebagai **staff@nusa.erp** (JKT01).

**Hasil yang diharapkan:**
- Dokumen HQ tidak terlihat.
- Staf dapat membuat **draf** faktur.
- Tombol **Posting** dan **Catat Pembayaran** tidak muncul.
- Reporting tidak dapat diakses.

2. Sebagai admin: **Apps Catalog** → nonaktifkan **Invoicing**.

**Hasil yang diharapkan:**
- Menu Invoicing hilang.
- Smart Button Faktur/Tagihan di SO, PO, dan Kontak hilang.
- Sales tetap berjalan.

3. Aktifkan kembali Invoicing.

---

## Ringkasan Checklist

| No | Skenario | Lulus |
|---|---|---|
| 1 | Akun & jurnal default, ganti nama akun, jurnal bank baru | ☐ |
| 2 | Faktur manual: draf tanpa jurnal, posting seimbang, PDF | ☐ |
| 3 | Pembayaran parsial, tolak kelebihan bayar, lunas | ☐ |
| 4 | Pembatalan pembayaran dengan jurnal pembalik | ☐ |
| 5 | Nota kredit diterapkan ke faktur asal | ☐ |
| 6 | Uang muka %, batas nilai, potongan di faktur final, pendapatan sekali | ☐ |
| 7 | Penagihan berdasarkan pengiriman nyata | ☐ |
| 8 | Tagihan dari PO (diterima), duplikat referensi ditolak | ☐ |
| 9 | Satu pembayaran untuk banyak tagihan | ☐ |
| 10 | Laporan saldo, Smart Button kontak, overview | ☐ |
| 11 | Hak akses staf, nonaktifkan modul | ☐ |

Jika ada langkah yang hasilnya tidak sesuai, catat **nomor langkah, pesan error, dan tangkapan layar**.
