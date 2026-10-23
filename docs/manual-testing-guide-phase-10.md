# Panduan Pengujian Manual — Fase 10 Inventory & Warehouse

Panduan langkah demi langkah untuk menguji modul Inventory langsung di browser.
Jalankan skenario **berurutan**: angka stok pada setiap langkah bergantung pada langkah sebelumnya.

> Contoh angka di bawah memakai produk demo **Kursi Kantor Ergonomis**, **Meja Kantor Minimalis**, dan **Kabel HDMI 2 Meter** dengan satuan dasar *Pieces (pcs)*.
> Jika satuan dasar produk Anda berbeda, sesuaikan nama satuannya. Logika angkanya tetap sama.

---

## 0. Persiapan

1. Pastikan PostgreSQL berjalan.
2. Di root proyek, jalankan:
   ```bash
   pnpm install
   pnpm build:manifest
   pnpm db:push        # menambah tabel inventory (aman, hanya penambahan)
   pnpm db:generate    # hentikan API terlebih dahulu jika muncul error EPERM di Windows
   ```
3. Jalankan (atau **restart**) backend dan frontend di dua terminal:
   ```bash
   pnpm dev:api
   pnpm dev:web
   ```
   Restart API diperlukan agar bootstrap mendaftarkan izin Inventory dan memasang modulnya.
4. Buka `http://localhost:3000`, lalu login sebagai **admin@nusa.erp / Admin123!** (perusahaan aktif: HQ).

**Hasil yang diharapkan:** login berhasil, perusahaan aktif *PT Nusa Teknologi Mandiri (Pusat)*.

---

## 1. Modul & Navigasi

1. Buka **App Launcher** (ikon grid di kiri atas) dan cari "Inventory".
2. Klik **Inventory**.

**Hasil yang diharapkan:**
- Navigasi kontekstual (pill horizontal) menampilkan: Overview, Operations, Receipts, Deliveries, Internal Transfers, Adjustments, Products, Stock Movements, Reporting, Warehouses, Locations.
- Tidak ada sidebar permanen.
- Halaman **Overview** menampilkan ajakan *"Mulai dengan membuat gudang"* dan semua angka bernilai 0.
- Di **Apps Catalog** (`/admin/apps`), modul Inventory berstatus terpasang.

---

## 2. Gudang & Lokasi

### 2.1 Membuat gudang
1. Buka **Warehouses** → klik **Gudang Baru**. Form terbuka sebagai tab penuh, bukan popup.
2. Isi Nama `Gudang Utama`, Kode `WH`, lalu klik **Simpan**.

**Hasil yang diharapkan:** halaman detail gudang terbuka dengan *Lokasi stok utama* `WH/STOCK`.

3. Ulangi untuk Nama `Gudang Cabang`, Kode `CB`.

### 2.2 Kode duplikat
1. Buat gudang baru dengan kode `wh` (huruf kecil).

**Hasil yang diharapkan:** muncul error *Kode gudang "WH" sudah digunakan*. Kode otomatis diubah menjadi huruf besar.

### 2.3 Sub-lokasi & hierarki
1. Buka **Locations** → **Lokasi Baru**.
2. Isi Nama `Rak A`, Kode segmen `RAKA`, Gudang `WH`, Lokasi induk `WH/STOCK`, lalu **Simpan**.
3. Buat lagi: Nama `Bin 1`, Kode segmen `BIN1`, Lokasi induk `WH/STOCK/RAKA`.

**Hasil yang diharapkan:** daftar lokasi tampil berjenjang (menjorok): `WH/STOCK` → `WH/STOCK/RAKA` → `WH/STOCK/RAKA/BIN1`.

### 2.4 Mencegah hierarki sirkular
1. Klik baris `WH/STOCK/RAKA` untuk membuka form edit.
2. Ubah **Lokasi induk** menjadi `WH/STOCK/RAKA/BIN1`, lalu **Simpan**.

**Hasil yang diharapkan:** error *Hierarki sirkular terdeteksi*.

### 2.5 Lokasi virtual
1. Di **Locations**, pilih filter **Lokasi virtual**.

**Hasil yang diharapkan:** terdapat `VIRTUAL/SUPPLIER`, `VIRTUAL/CUSTOMER`, dan `VIRTUAL/ADJUSTMENT`. Baris ini tidak dapat diklik atau diedit.

---

## 3. Penerimaan Barang Manual

1. Buka **Receipts** → **Penerimaan Baru**.
2. Lokasi tujuan `WH/STOCK`, Pemasok `PT Maju Bersama`.
3. Pada tabel Produk pilih **Kursi Kantor Ergonomis**. Satuan otomatis terisi. Isi Kuantitas rencana `10`.
4. Klik **Simpan Draf**.

**Hasil yang diharapkan:** detail dokumen `IN/2026/00000x` berstatus **Draf**.

5. Buka **Products** (pill Inventory) dan cari "Kursi".

**Hasil yang diharapkan:** Kursi **belum** muncul atau stoknya masih 0. Draf tidak mengubah stok.

6. Kembali ke tab penerimaan, klik **Isi sesuai rencana** (kolom *Diproses* = 10), lalu **Validasi**.
7. Di dialog konfirmasi, klik **Validasi & posting stok**.

**Hasil yang diharapkan:**
- Status menjadi **Selesai**, tombol Edit dan Validasi hilang.
- Smart Button **Mutasi Stok = 1** muncul.
- Di **Products**, Kursi = **10 pcs**.
- Di **Overview**, *Produk berstok* = 1 dan tabel mutasi terbaru menampilkan dokumen ini.

---

## 4. Penerimaan Parsial & Backorder

1. Buat **Penerimaan Baru**: `WH/STOCK`, **Meja Kantor Minimalis**, rencana `10`, lalu **Simpan Draf**.
2. Isi *Diproses* = `4`, lalu klik **Validasi**.
3. Dialog menyebutkan sebagian kuantitas belum diproses. Biarkan centang **Buat backorder untuk sisa kuantitas** aktif, lalu konfirmasi.

**Hasil yang diharapkan:**
- Muncul info *"Sisa kuantitas dipindahkan ke backorder IN/…"* beserta tautannya.
- Smart Button **Backorder** muncul. Dokumen backorder berstatus Draf dengan rencana **6**.
- Stok Meja = 4.

---

## 5. Pengiriman & Stok Tidak Cukup

1. Buka **Deliveries** → **Pengiriman Baru**. Lokasi asal `WH/STOCK`, Kursi, rencana `15`, lalu **Simpan Draf**.
2. Isi *Diproses* = `15`, lalu **Validasi** dan konfirmasi.

**Hasil yang diharapkan:**
- Error merah: *Stok tidak mencukupi di lokasi WH/STOCK: "Kursi Kantor Ergonomis": tersedia 10 pcs, dibutuhkan 15 pcs*.
- Status tetap Draf dan stok tetap 10.

3. Ubah *Diproses* menjadi `3`, lalu validasi lagi. Pada dialog, **hapus centang** backorder.

**Hasil yang diharapkan:** status Selesai, tidak ada backorder, stok Kursi = **7**.

---

## 6. Reservasi Stok

1. Buat **Pengiriman Baru**: `WH/STOCK`, Kursi, rencana `7`, lalu **Simpan Draf**.
2. Klik **Cadangkan Stok**.

**Hasil yang diharapkan:** status **Siap**, dan kolom *Dicadangkan* = 7.

3. Buka **Products** (modul Products) → detail **Kursi Kantor Ergonomis**.

**Hasil yang diharapkan:** Smart Button **Stok di Tangan = 7 pcs** dan **Tersedia (dicadangkan 7) = 0 pcs**.

4. Buka **Internal Transfers** → **Transfer Baru**. Asal `WH/STOCK`, tujuan `CB/STOCK`, Kursi `1`, Simpan Draf, isi Diproses 1, lalu Validasi.

**Hasil yang diharapkan:** error *Stok tidak mencukupi … tersedia 0 pcs*. Stok yang sudah dicadangkan tidak boleh diambil operasi lain.

5. Kembali ke pengiriman yang dicadangkan dan klik **Lepas Reservasi**.

**Hasil yang diharapkan:** status kembali **Draf**, dan Smart Button produk tidak lagi menampilkan stok dicadangkan.

---

## 7. Transfer Internal

1. Buka transfer dari langkah 6.4 dan isi *Diproses* = `2`.
2. Klik **Validasi** lalu konfirmasi.

**Hasil yang diharapkan:**
- Status Selesai.
- **Reporting** (per gudang): Kursi di `WH` = **5**, di `CB` = **2**.
- **Products** (per produk): total Kursi tetap **7**. Transfer tidak menggandakan stok.

---

## 8. Penyesuaian Stok (Stock Opname)

1. Buka **Adjustments** → **Penyesuaian Baru**.
2. Lokasi yang dihitung `WH/STOCK`, Alasan **Koreksi hasil hitung**.
3. Pilih Kursi. Kolom *Stok sistem* menampilkan **5**. Isi *Hasil hitung fisik* = `8`.
4. Klik **Simpan Draf**, lalu **Validasi**.

**Hasil yang diharapkan:** dialog peringatan *Posting penyesuaian stok?* muncul.

5. Klik **Ya, posting penyesuaian**.

**Hasil yang diharapkan:**
- Kolom *Selisih diposting* = **+3 pcs** (hijau).
- Stok Kursi di WH = 8 dan total = 10.
- Klik **Validasi** lagi tidak mungkin, karena tombolnya sudah hilang.

> Variasi: buat penyesuaian dengan hasil hitung **lebih kecil** dari stok sistem. Selisihnya akan tampil negatif (merah).

---

## 9. Integrasi Purchase → Penerimaan

1. Buka **Purchase** → buat RFQ baru. Vendor `PT Maju Bersama`, produk **Kabel HDMI 2 Meter**, Kuantitas `1`, Satuan **Dozen**, harga bebas. Simpan.
2. Di detail RFQ, klik **Konfirmasi Pesanan (PO)** lalu konfirmasi.

**Hasil yang diharapkan:**
- Smart Button **Penerimaan = 1 · 1 terbuka** muncul. Stok kabel **belum** bertambah.

3. Klik Smart Button **Penerimaan**. Dokumen penerimaan terbuka dengan Rencana **1 dozen** dan Smart Button **Pesanan Pembelian** yang mengarah ke PO.
4. Isi *Diproses* = `1.5`, lalu Validasi.

**Hasil yang diharapkan:** error *Kuantitas … melebihi sisa pesanan … Penerimaan berlebih tidak diizinkan*.

5. Isi *Diproses* = `0.5`, lalu Validasi dengan backorder.

**Hasil yang diharapkan:**
- Stok kabel = **6 pcs** (0,5 lusin).
- Backorder berisi 0,5 dozen.
- Smart Button di PO menjadi **Penerimaan = 2**. Klik untuk membuka daftar penerimaan yang difilter PO tersebut.

6. Validasi backorder dengan 0.5.

**Hasil yang diharapkan:** stok kabel = 12 pcs, dan tombol **Buat Penerimaan** di PO tidak menghasilkan dokumen baru karena tidak ada sisa.

---

## 10. Integrasi Sales → Pengiriman

1. Buka **Sales** → buat penawaran baru untuk pelanggan `PT Maju Bersama` dengan baris **Kursi Kantor Ergonomis** `4` dan **Jasa Instalasi Perangkat** `1`.
2. Klik **Konfirmasi Pesanan Resmi**.

**Hasil yang diharapkan:**
- Smart Button **Pengiriman = 1 · 1 terbuka** muncul. Stok Kursi **tidak** berkurang saat konfirmasi.

3. Buka pengiriman tersebut.

**Hasil yang diharapkan:** hanya ada baris **Kursi** (4). Jasa tidak dikirim.

4. Isi *Diproses* = `2`, lalu Validasi dengan **centang backorder dihapus**.
5. Kembali ke detail Sales Order.

**Hasil yang diharapkan:** muncul tombol **Buat Pengiriman**, karena ada sisa 2 tanpa dokumen terbuka.

6. Klik **Buat Pengiriman**.

**Hasil yang diharapkan:** pengiriman kedua terbuka dengan rencana **2**.

7. Isi *Diproses* = `3`, lalu Validasi.

**Hasil yang diharapkan:** error kuantitas melebihi sisa pesanan (overshipping ditolak).

8. Isi `2`, lalu Validasi.

**Hasil yang diharapkan:** Smart Button **Pengiriman = 2** dan tombol *Buat Pengiriman* hilang.

> Pesanan lama `SO/2026/000001` (dikonfirmasi sebelum Inventory ada) belum punya pengiriman. Buka pesanan itu dan klik **Buat Pengiriman** untuk membuatnya.

---

## 11. Pembatalan

1. Buka pengiriman Kursi 7 dari langkah 6 (status Draf), klik **Batalkan**, isi alasan `Tidak jadi kirim`, lalu konfirmasi.

**Hasil yang diharapkan:** banner **OPERASI STOK DIBATALKAN** muncul beserta alasannya, dan stok tidak berubah.

2. Buat dan konfirmasi Sales Order baru (Kursi 1). Lalu batalkan Sales Order tersebut dengan sebuah alasan.

**Hasil yang diharapkan:** Smart Button **Pengiriman** pada SO menunjuk ke dokumen berstatus **Dibatalkan**.

---

## 12. Mutasi Stok & Laporan

1. Buka **Stock Movements**.

**Hasil yang diharapkan:** semua mutasi tampil, terbaru di atas.

2. Coba filter Produk = Kursi, filter Gudang = CB, dan rentang tanggal kemarin s.d. kemarin (hasil kosong).
3. Klik salah satu baris mutasi.

**Hasil yang diharapkan:** dokumen operasi asalnya terbuka di tab workspace.

4. Buka **Reporting** dan coba ketiga mode: **Per produk**, **Per gudang**, **Per lokasi**.

**Hasil yang diharapkan:** angka konsisten dengan langkah sebelumnya, dan kolom *Tersedia* = *Stok di tangan* − *Dicadangkan*.

5. Buka detail produk Kursi di modul Products → klik Smart Button **Stok di Tangan**.

**Hasil yang diharapkan:** laporan per lokasi khusus Kursi.

---

## 13. Validasi Form & Perubahan Belum Disimpan

1. Buka **Penerimaan Baru**, lalu langsung klik **Simpan Draf** tanpa memilih produk.

**Hasil yang diharapkan:** pesan *Pilih produk dan satuan* tampil pada baris.

2. Coba memilih produk jasa.

**Hasil yang diharapkan:** produk jasa tidak muncul di pilihan, karena hanya barang (GOODS) yang ditampilkan.

3. Isi catatan, lalu klik tab workspace lain.

**Hasil yang diharapkan:** dialog **Buang perubahan?** muncul.
- **Tetap di sini**: form tetap terbuka.
- **Buang perubahan**: pindah ke tab yang dipilih.

---

## 14. Pengarsipan Gudang

1. Buka **Warehouses** → `WH` → **Edit**, matikan **Gudang aktif**, lalu **Simpan**.

**Hasil yang diharapkan:** error *Gudang "WH" masih memiliki stok atau reservasi aktif*.

2. Buka lokasi `WH/STOCK/RAKA/BIN1` (kosong), matikan **Lokasi aktif**, lalu Simpan.

**Hasil yang diharapkan:** berhasil.

---

## 15. Hak Akses & Isolasi Perusahaan (Staf)

### 15.1 Siapkan gudang JKT01
1. Masih sebagai admin, ganti perusahaan aktif ke **Cabang Jakarta Barat (JKT01)** lewat topbar.
2. Buat dua gudang di JKT01: kode `JKT` dan `JK2`.

### 15.2 Uji sebagai staf
1. Logout, lalu login sebagai **staff@nusa.erp / Staff123!**.
2. Buka **Inventory → Warehouses**.

**Hasil yang diharapkan:**
- Hanya gudang JKT01 yang terlihat. Data HQ (WH, CB) tidak terlihat.
- Tombol **Gudang Baru** tidak ada.

3. Buka **Receipts**. Buat penerimaan ke `JKT/STOCK` untuk produk JKT01 (jika ada), lalu validasi.

**Hasil yang diharapkan:** berhasil, karena staf boleh memproses penerimaan.

4. Buat **Transfer Baru** dari `JKT/STOCK` ke `JK2/STOCK`, lalu simpan.

**Hasil yang diharapkan:**
- Tombol **Validasi** tidak ada (staf tidak punya izin validasi transfer).
- Tombol **Batalkan** tidak ada.

5. Buka **Adjustments**.

**Hasil yang diharapkan:** tidak ada tombol **Penyesuaian Baru**.

> Jika JKT01 belum punya produk, buat dulu lewat modul Products sebagai staf (staf memiliki izin membuat produk).

---

## 16. Nonaktifkan & Aktifkan Modul

1. Login kembali sebagai admin (HQ) → **Apps Catalog** → **Inventory** → **Nonaktifkan**.

**Hasil yang diharapkan:**
- Inventory hilang dari App Launcher, dan tab Inventory yang terbuka ditutup.
- Detail Sales Order dan PO tidak lagi menampilkan Smart Button Pengiriman/Penerimaan.
- Detail produk tidak menampilkan Stok di Tangan.

2. Buat dan konfirmasi Sales Order baru.

**Hasil yang diharapkan:** konfirmasi tetap berhasil. Sales berjalan tanpa Inventory.

3. Aktifkan kembali Inventory. Buka Sales Order dari langkah 2.

**Hasil yang diharapkan:** tombol **Buat Pengiriman** tersedia untuk membuat dokumen pengirimannya.

---

## Ringkasan Checklist

| No | Skenario | Lulus |
|---|---|---|
| 1 | Modul & navigasi Inventory | ☐ |
| 2 | Gudang, kode duplikat, hierarki & cegah sirkular | ☐ |
| 3 | Penerimaan manual: draf tanpa efek, validasi menambah stok | ☐ |
| 4 | Penerimaan parsial & backorder | ☐ |
| 5 | Stok tidak cukup ditolak, pengiriman berhasil | ☐ |
| 6 | Reservasi memblokir operasi lain & dapat dilepas | ☐ |
| 7 | Transfer internal tanpa mengubah total | ☐ |
| 8 | Penyesuaian: selisih dihitung sistem | ☐ |
| 9 | PO → penerimaan, konversi lusin, over-receipt ditolak | ☐ |
| 10 | SO → pengiriman, jasa dilewati, overshipping ditolak | ☐ |
| 11 | Pembatalan operasi & pembatalan pesanan | ☐ |
| 12 | Mutasi stok & laporan konsisten | ☐ |
| 13 | Validasi form & dialog perubahan belum disimpan | ☐ |
| 14 | Gudang berisi stok tidak dapat diarsipkan | ☐ |
| 15 | Hak akses staf & isolasi perusahaan | ☐ |
| 16 | Nonaktifkan modul, Sales tetap berjalan | ☐ |

Jika ada langkah yang hasilnya tidak sesuai, catat **nomor langkah, pesan error, dan tangkapan layar** untuk perbaikan.
