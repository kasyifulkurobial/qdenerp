# Panduan Pengujian Manual — Fase 13 Point of Sale (POS)

Jalankan skenario **berurutan**. Angka di setiap langkah bergantung pada langkah sebelumnya.

Produk yang dipakai adalah data contoh HQ di database dev:

| Produk | Harga jual | Barcode |
|---|---|---|
| Kabel HDMI 2 Meter | Rp 85.000 | `899200200001` |
| Kemeja Seragam | Rp 175.000 | `899300300001` |
| Kursi Kantor Ergonomis | Rp 1.250.000 | `899100100001` |

Ganti dengan produk lain jika data Anda berbeda.

Pengujian ini **tidak bisa** saya lakukan di browser dari sisi saya. Perhatikan terutama tampilan layar kasir, pencetakan, dan tampilan di layar sempit.

---

## 0. Persiapan

1. Pastikan PostgreSQL berjalan.
2. Di root proyek, jalankan:
   ```bash
   pnpm build:manifest
   pnpm db:generate
   ```
   Skema POS sudah di-push ke `nusa_erp` (hanya tabel baru; data lama tidak berubah).
3. **Hentikan lalu jalankan ulang** `pnpm dev:api`. Saat generate, mesin Prisma sempat terkunci oleh proses API yang sedang berjalan. Restart juga mendaftarkan izin dan memasang modul POS. Lalu jalankan `pnpm dev:web`.
4. Login sebagai **admin@nusa.erp / Admin123!** (perusahaan HQ).
5. Buka App Launcher → **Point of Sale**.

**Hasil yang diharapkan:** muncul pill Overview, Open Register, Orders, Sessions, Payments, Reporting, dan Configuration. Tidak ada sidebar permanen.

---

## 1. Gudang dan Stok Awal (Inventory)

Database dev belum memiliki gudang.

1. Buka **Inventory → Warehouses → Gudang Baru**. Isi Kode `TK1` dan Nama `Toko Utama`, lalu simpan.

   **Hasil yang diharapkan:** lokasi `TK1/STOCK` dibuat otomatis.

2. Buka **Inventory → Receipts → Operasi Baru**. Isi:
   - Tujuan: `TK1/STOCK`
   - Baris: Kabel HDMI 2 Meter `10`, Kemeja Seragam `5`, Kursi Kantor Ergonomis `1`

   Simpan, lalu **Validasi**.

   **Hasil yang diharapkan:** stok di `TK1/STOCK` menjadi 10, 5, dan 1.

---

## 2. Akuntansi untuk Selisih Kas

1. Buka **Accounting → Chart of Accounts**. Jika belum, klik **Tambah Bagan Awal**.

   **Hasil yang diharapkan:** akun **6900 Beban Lain-lain** tersedia. Akun ini dipakai untuk selisih kas.

---

## 3. Konfigurasi POS

1. Buka **POS → Configuration**.

   **Hasil yang diharapkan:** metode **Tunai**, **Transfer Bank**, dan **QRIS** dibuat otomatis. Transfer Bank dan QRIS memakai jurnal `BNK`; Tunai memakai "Jurnal kas kasir".

2. Klik **Kasir Baru** (form terbuka sebagai tab penuh). Isi:
   - Kode `K01`, Nama `Kasir Depan`
   - Gudang `TK1`, Lokasi stok `TK1/STOCK`
   - Jurnal kas laci `CSH`, Akun selisih kas `6900`
   - Batas diskon `10`

   Klik **Simpan**.

   **Hasil yang diharapkan:** kasir K01 tampil di tabel.

3. Uji validasi: buat kasir lain dengan Akun selisih **4100 Pendapatan Penjualan**.

   **Hasil yang diharapkan:** ditolak, karena akun sistem tidak boleh dipakai untuk selisih kas.

4. Klik metode **QRIS**.

   **Hasil yang diharapkan:** ada catatan bahwa sistem tidak membuat kode QRIS dan tidak menerima status pembayaran otomatis.

---

## 4. Buka Sesi Kasir

1. Buka **POS → Open Register** dan klik kartu **Kasir Depan**.

   **Hasil yang diharapkan:** layar kasir terbuka **penuh tanpa topbar dan tab ERP**. Di kiri atas ada tombol **ERP** untuk kembali.

2. Isi Kas awal `200000`, lalu klik **Buka sesi**.

   **Hasil yang diharapkan:**
   - Bilah atas menampilkan nomor sesi `K01/SES/2026/000001` dan nama Anda.
   - Indikator **Online** berwarna hijau.
   - Produk tampil dalam grid, lengkap dengan stok di lokasi kasir.

3. Di tab lain, buka **POS → Open Register** lalu kasir yang sama.

   **Hasil yang diharapkan:** sesi yang sama tampil (tidak ada sesi kedua).

---

## 5. Pencarian, Barcode, Keranjang

1. Ketik `kabel` di kotak cari.

   **Hasil yang diharapkan:** hanya Kabel HDMI yang tampil.

2. Kosongkan kotak cari. Ketik `899200200001` lalu tekan **Enter** (cara kerja scanner barcode sama: mengetik kode lalu Enter).

   **Hasil yang diharapkan:** Kabel HDMI masuk keranjang dengan kuantitas 1. Kotak cari kosong lagi dan tetap fokus.

3. Ulangi Enter dengan kode yang sama.

   **Hasil yang diharapkan:** kuantitas menjadi 2.

4. Ketik `000000` lalu Enter.

   **Hasil yang diharapkan:** muncul pesan "Tidak ada produk untuk …".

5. Klik kartu **Kemeja Seragam**. Di keranjang, isi Diskon `10` lalu `15`.

   **Hasil yang diharapkan:** nilai 15 dibatasi menjadi 10 (maks. 10%).

6. Tekan **F2**.

   **Hasil yang diharapkan:** fokus kembali ke kotak cari.

7. Klik **Kursi Kantor Ergonomis**.

   **Hasil yang diharapkan:** setelah satu unit masuk keranjang, kartunya langsung nonaktif karena stoknya hanya 1. Tombol + pada baris keranjang juga nonaktif.

8. Hapus Kursi dari keranjang dengan ikon ×.

**Hasil yang diharapkan (total keranjang):**

| | |
|---|---|
| Subtotal | 2 × 85.000 + 175.000 = **Rp 345.000** |
| Diskon | **Rp 17.500** |
| Total | **Rp 327.500** |

Ada keterangan "Perkiraan; total final dihitung server".

---

## 6. Bayar Tunai dan Struk

1. Tekan **F9** (atau klik **Bayar**).

   **Hasil yang diharapkan:** dialog Pembayaran menampilkan Rp 327.500, dengan baris Tunai berisi nominal pas.

2. Klik tombol cepat **Rp 350.000**.

   **Hasil yang diharapkan:** Kembalian **Rp 22.500**.

3. Klik **Selesaikan transaksi**.

   **Hasil yang diharapkan:** dialog "Transaksi selesai" menampilkan:
   - Kembalian Rp 22.500
   - Pratinjau struk: nomor `POS/2026/000001`, kasir, barang, diskon, total, uang Tunai 350.000, kembalian

4. Klik **Cetak 80 mm**.

   **Hasil yang diharapkan:** dialog cetak browser hanya berisi struk (lebar ±72 mm), tanpa bagian layar lain. Coba juga **58 mm** dan **PDF A4**.

5. Klik **Transaksi baru**.

   **Hasil yang diharapkan:** keranjang kosong. Stok Kabel turun menjadi 8 dan Kemeja menjadi 4.

---

## 7. Transfer Bank: Menunggu Verifikasi

1. Masukkan 1 Kabel HDMI, lalu buka **Bayar**. Ganti metode ke **Transfer Bank**, isi referensi `BCA-0001`, dan **biarkan kotak konfirmasi kosong**.

   **Hasil yang diharapkan:**
   - Ada catatan bahwa memindai QR atau melihat bukti di layar pelanggan bukan bukti pembayaran.
   - Tombol berubah menjadi **Simpan, tunggu verifikasi**.

2. Klik tombol tersebut.

   **Hasil yang diharapkan:**
   - Muncul "Menunggu verifikasi pembayaran".
   - Stok Kabel **tidak** berkurang (tetap 8).

3. Klik **Buka transaksi**.

   **Hasil yang diharapkan:** halaman transaksi berstatus **Menunggu verifikasi**, dengan peringatan bahwa stok dan jurnal belum tercatat.

4. Klik **Konfirmasi dana**. Isi referensi `BCA-0001`, lalu klik **Ya, dana sudah diterima**.

   **Hasil yang diharapkan:**
   - Status **Selesai** dengan nomor POS baru.
   - Pembayaran **Dikonfirmasi** dengan nama Anda dan keterangan "manual".
   - Bagian Jurnal: Debit **1020 Bank** Rp 85.000, Kredit **4100 Pendapatan** Rp 85.000.
   - Stok Kabel menjadi 7.

---

## 8. QRIS + Tunai (Pembayaran Terpisah)

1. Kembali ke layar kasir lewat tombol **Ke layar kasir** atau menu Open Register.
2. Masukkan 2 Kemeja Seragam (total Rp 350.000), lalu buka **Bayar**.
3. Klik **Tambah transfer / QRIS** dan pilih **QRIS**:
   - Nominal `300000`
   - Centang konfirmasi **tanpa** referensi

   **Hasil yang diharapkan:** peringatan "Isi referensi QRIS…".

4. Isi referensi `QR-778`. Pada baris Tunai, isi `100000`.

   **Hasil yang diharapkan:** Tunai yang harus dibayar Rp 50.000, Kembalian **Rp 50.000**.

5. Selesaikan transaksi.

   **Hasil yang diharapkan:** jurnal mendebit Bank Rp 300.000 dan Kas Rp 50.000 (bukan 100.000: kembalian tidak dicatat sebagai penerimaan).

---

## 9. Koneksi Terputus

1. Masukkan 1 Kabel HDMI ke keranjang.
2. Di DevTools browser → Network, pilih **Offline**.

   **Hasil yang diharapkan:** indikator berubah merah (**Offline**). Tombol Bayar nonaktif dengan pesan "Tidak ada koneksi…".

3. Kembalikan ke **Online**.

**Simulasi hasil yang tidak diketahui (server tidak menjawab):**

1. Buka dialog Bayar dengan uang pas. **Hentikan sementara** `pnpm dev:api` (Ctrl+C di terminalnya), lalu klik **Selesaikan transaksi**.

   **Hasil yang diharapkan:** muncul kotak kuning "Status transaksi belum diketahui". Keranjang terkunci, sehingga isinya tidak bisa diubah.

2. Jalankan lagi `pnpm dev:api`, tunggu sampai siap, lalu klik **Periksa status**.

   **Hasil yang diharapkan:** muncul "Server belum mencatat transaksi ini…". Klik **Kirim ulang**.

   **Hasil yang diharapkan:** transaksi selesai **satu kali** (cek di POS → Orders: hanya ada satu transaksi baru).

3. Muat ulang halaman (F5) saat keranjang berisi barang.

   **Hasil yang diharapkan:** isi keranjang kembali.

---

## 10. Stok Tidak Cukup

1. Masukkan Kemeja Seragam sebanyak sisa stok, lalu ubah kuantitasnya langsung di keranjang menjadi `50`. Bayar.

   **Hasil yang diharapkan:** ditolak dengan "Stok tidak mencukupi di lokasi TK1/STOCK…". Tidak ada transaksi baru dan stok tidak berubah.

2. Kembalikan kuantitas ke angka yang benar, atau hapus barisnya.

---

## 11. Retur

1. Buka **POS → Orders**, lalu transaksi pertama (`POS/2026/000001`).

   **Hasil yang diharapkan:** Smart Buttons menampilkan Sesi Kasir, Mutasi Stok (nomor dokumen DELIVERY), dan Retur (0).

2. Klik **Retur**. Form retur terbuka sebagai tab penuh. Isi:
   - Kabel HDMI: Diretur `1`, centang **Layak jual**
   - Kemeja Seragam: Diretur `1`, **jangan** centang (rusak)
   - Metode: Tunai, dari laci sesi K01
   - Alasan: `Salah ukuran dan kemeja rusak`
   - Centang "Uang sudah saya serahkan"

   **Hasil yang diharapkan:** judul bagian menampilkan pengembalian **Rp 242.500** (85.000 + 157.500 setelah diskon).

3. Klik **Proses retur → Ya**.

   **Hasil yang diharapkan:**
   - Status **Diretur sebagian**.
   - Bagian Retur berisi nomor `POSR/2026/000001` dengan alasan dan kondisi barang.
   - Ada jurnal pembalik: Debit 4100, Kredit 1010 Kas.
   - Stok Kabel **naik 1**; stok Kemeja **tidak** berubah (barang rusak).

4. Buka retur lagi dan isi Kabel `5`.

   **Hasil yang diharapkan:** muncul pesan "Kuantitas retur melebihi sisa…" dan tombol **Proses retur** nonaktif. Izin retur tidak dimiliki peran Employee; ini diuji di langkah 14.

---

## 12. Tutup Sesi

1. Buka **POS → Sessions** → sesi `K01/SES/…`.

   **Hasil yang diharapkan:** Kas seharusnya saat ini = 200.000 + 327.500 + 50.000 + (penjualan tunai lain dari langkah 9) − 242.500 (retur tunai).

2. Buat satu transaksi Transfer **tanpa konfirmasi** di layar kasir (seperti langkah 7.1–7.2). Kembali ke sesi dan klik **Mulai tutup sesi**.

   **Hasil yang diharapkan:**
   - Status **Hitung kas**.
   - Smart Button "Menunggu verifikasi" bernilai 1.
   - Di layar kasir, penjualan baru dihentikan dengan pesan "Sesi sedang ditutup".

3. Isi uang dihitung sama dengan kas seharusnya.

   **Hasil yang diharapkan:** tombol Tutup sesi terkunci dengan pesan "Masih ada 1 transaksi menunggu verifikasi".

4. Buka transaksi tertunda itu dan klik **Batalkan** dengan alasan `Pelanggan batal`.
5. Kembali ke sesi. Isi uang dihitung **Rp 500 lebih kecil** dari kas seharusnya.

   **Hasil yang diharapkan:** tertulis "Kurang Rp 500", dan kolom alasan wajib diisi.

6. Isi alasan `Kurang kembalian receh`, lalu klik **Tutup sesi → Ya**.

   **Hasil yang diharapkan:**
   - Status **Ditutup**.
   - Selisih **−Rp 500** beserta alasannya.
   - Jurnal: Debit **6900** Rp 500, Kredit **1010 Kas** Rp 500.

7. Buka layar kasir lagi.

   **Hasil yang diharapkan:** kasir meminta membuka sesi baru, dan sesi lama tidak dapat diubah.

---

## 13. Laporan dan Smart Buttons

1. Buka **POS → Reporting** (rentang bulan ini).

   **Hasil yang diharapkan:**
   - Penjualan kotor, Diskon, Penjualan bersih, Retur, dan Bersih setelah retur. Penjualan bersih − retur = angka terakhir.
   - Tabel per hari WIB, per metode (Tunai, Transfer Bank, QRIS sesuai langkah di atas), per kasir, per petugas, dan per produk (Kabel: diretur 1).
   - Tabel selisih kas sesi menampilkan −500.

2. Buka **Products → Kabel HDMI 2 Meter**.

   **Hasil yang diharapkan:** Smart Button **Transaksi POS** dengan jumlah transaksi yang memuat produk ini. Klik untuk membuka daftar yang terfilter.

3. Buka **Accounting → General Ledger → 1010 Kas** untuk hari ini.

   **Hasil yang diharapkan:** baris penjualan POS, retur, dan selisih kas, dengan saldo berjalan.

---

## 14. Hak Akses, Perusahaan, Modul

1. Login sebagai **staff@nusa.erp** (JKT01).

   **Hasil yang diharapkan:**
   - Menu Reporting tidak muncul.
   - Configuration hanya bisa dibaca.
   - Kasir HQ dan transaksi HQ tidak terlihat.

2. Sebagai admin di perusahaan **JKT01**, buat gudang dan kasir JKT, lalu buka sesi atas nama admin. Login sebagai staff dan buka kasir tersebut.

   **Hasil yang diharapkan:** ada peringatan "Sesi ini dibuka oleh …". Staff tidak dapat berjualan di sesi orang lain.

   Setelah admin menutup sesinya, staff dapat membuka sesi sendiri dan berjualan. Pada transaksinya, tombol **Retur** tidak muncul.

3. Sebagai admin, buka **Modules** dan coba nonaktifkan **Inventory**.

   **Hasil yang diharapkan:** ditolak, karena POS bergantung pada Inventory.

4. Nonaktifkan **Point of Sale**.

   **Hasil yang diharapkan:** menu POS dan Smart Button Transaksi POS hilang. Aktifkan kembali.

5. Perkecil jendela browser hingga sekitar 400–800 px, lalu buka layar kasir.

   **Hasil yang diharapkan:**
   - Keranjang menjadi panel bawah dengan ringkasan "Keranjang · n item · total".
   - Tombol **Bayar** tetap terlihat.
   - Tidak ada scroll horizontal.

---

## Ringkasan Checklist

- [ ] Kasir hanya menerima lokasi internal gudang yang sama dan jurnal Kas; akun sistem ditolak sebagai akun selisih.
- [ ] Satu sesi aktif per kasir; kas awal tercatat.
- [ ] Cari nama/SKU, barcode + Enter, kategori, stok tampil; stok habis tidak bisa ditambah.
- [ ] Total dihitung server; diskon dibatasi; kembalian benar; struk 58/80 mm dan PDF.
- [ ] Transfer/QRIS tanpa konfirmasi → menunggu verifikasi tanpa dampak stok/jurnal; konfirmasi menyelesaikan sekali.
- [ ] Offline memblokir pembayaran; status tidak diketahui dapat diperiksa dan dikirim ulang tanpa transaksi ganda.
- [ ] Stok tidak cukup ditolak tanpa sisa data.
- [ ] Retur sebagian: layak jual kembali ke stok, rusak tidak; jurnal pembalik; tidak bisa melebihi sisa.
- [ ] Tutup sesi: draf memblokir, kas seharusnya dihitung ulang, selisih dijurnal dengan alasan.
- [ ] Laporan konsisten; Smart Buttons menampilkan data nyata.
- [ ] RBAC kasir, isolasi perusahaan, dependensi modul, dan tampilan layar sempit.
