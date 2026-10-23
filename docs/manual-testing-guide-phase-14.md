# Panduan Pengujian Manual — Fase 14 Aplikasi UMKM (Retail, Restoran, Garmen, Proyek Jasa)

Jalankan skenario **berurutan**. Panduan ini memakai data dari panduan Fase 13: gudang `TK1`, kasir **Kasir Depan (K01)**, dan produk contoh HQ. Bila belum ada, kerjakan langkah 0–4 dari `manual-testing-guide-phase-13.md` lebih dulu.

Pengujian di browser **belum** dapat saya lakukan dari sisi saya. Perhatikan terutama:
- seret-lepas (drag and drop) kanban;
- navigasi keyboard di matriks ukuran;
- pembaruan otomatis layar dapur;
- tampilan di layar sempit.

---

## 0. Persiapan

1. Di root proyek, jalankan:
   ```bash
   pnpm build:manifest
   pnpm db:generate
   ```
   Skema sudah di-push ke `nusa_erp`: 22 tabel baru, data lama tidak berubah.
2. **Hentikan lalu jalankan ulang** `pnpm dev:api` (izin baru didaftarkan), lalu `pnpm dev:web`.
3. Login sebagai **admin@nusa.erp / Admin123!** (HQ).
4. Buka **Modules** dan pasang/aktifkan: **Retail**, **Restaurant**, **Garment**, **Service Projects**. Keempatnya sengaja **tidak** terpasang otomatis.

**Hasil yang diharapkan:**
- Keempat modul muncul di App Launcher.
- Coba nonaktifkan **Point of Sale**: ditolak, karena Retail dan Restaurant bergantung padanya.

---

## 1. Varian Produk (Products)

1. Buka **Products → Atribut Varian**. Buat dua atribut:
   - `Ukuran` dengan nilai `S, M, L, XL`
   - `Warna` dengan nilai `Merah:MRH, Biru:BRU`

   **Hasil yang diharapkan:** atribut tampil dengan kodenya.

2. Buat atribut `Ukuran` lagi.

   **Hasil yang diharapkan:** ditolak (nama sudah ada).

3. Buka **Products → Varian Produk → Template Baru**. Isi:
   - Nama `Kaos Polo`, Prefiks `KPOLO`
   - Barang, satuan pcs
   - Harga jual `85000`
   - Atribut **Ukuran** dan **Warna**

   Simpan.

4. Di detail template, centang ukuran **S, M, L** dan warna **Merah, Biru**.

   **Hasil yang diharapkan:** tertulis "6 kombinasi · 6 varian baru".

5. Klik **Buat 6 varian → Buat varian**.

   **Hasil yang diharapkan:** muncul 6 baris dengan SKU seperti `KPOLO-M-MRH`.

6. Centang **S, M, L, XL** × **Merah, Biru**, lalu buat.

   **Hasil yang diharapkan:** "2 varian dibuat, 6 kombinasi sudah ada dan dilewati". Total varian 8.

7. Klik satu varian, misalnya `KPOLO-M-MRH`.

   **Hasil yang diharapkan:** halaman produk biasa terbuka, dengan Smart Button **Varian Kaos Polo (8)**. Isi barcode `899500000001`, lalu simpan.

8. Buka produk lama mana pun (misalnya Kabel HDMI).

   **Hasil yang diharapkan:** halaman produk tetap seperti sebelumnya, tanpa tombol varian.

---

## 2. Retail: Daftar Harga dan Katalog

1. Terima stok varian `KPOLO-M-MRH` sebanyak **5** ke `TK1/STOCK` lewat **Inventory → Receipts**.
2. Buka **Retail → Price Lists → Daftar Harga Baru**. Isi:
   - Nama `Umum`, Prioritas `10`, semua kasir
   - Baris 1: Template **Kaos Polo (semua varian)**, Diskon `10` %
   - Baris 2: Produk `KPOLO-S-MRH`, Harga tetap `70000`

   Simpan.

3. Buat daftar harga `Bentrok` dengan prioritas `10`, semua kasir, tanpa tanggal.

   **Hasil yang diharapkan:** ditolak karena bentrok (cakupan dan prioritas sama, periode tumpang tindih).

4. Buat daftar harga `Kasir Depan` dengan prioritas `1`, kasir **Kasir Depan**, baris produk `KPOLO-M-MRH` harga tetap `60000`.
5. Buka **Retail → Catalog**, pilih *Harga untuk kasir* = Kasir Depan.

   **Hasil yang diharapkan:**

   | Varian | Harga berlaku | Asal harga |
   |---|---|---|
   | `KPOLO-M-MRH` | **Rp 60.000** | Kasir Depan |
   | `KPOLO-S-MRH` | **Rp 70.000** | Umum, baris produk mengalahkan template |
   | `KPOLO-L-BRU` | **Rp 76.500** | Umum, diskon 10% |
   | Produk lain | harga master | — |

   - Stok `KPOLO-M-MRH` tertulis 5.

6. Ganti tampilan ke **Kartu** lewat ViewSwitcher.
7. Ketik `899500000001` di kotak cari, lalu tekan Enter.

   **Hasil yang diharapkan:** halaman produk varian itu terbuka.

8. Di layar kasir POS, cari `KPOLO-M-MRH`.

   **Hasil yang diharapkan:** harga **Rp 60.000**. Jual 1 unit dengan tunai: struk dan detail transaksi menagih 60.000.

---

## 3. Restoran

1. Buat menu di **Products**:
   - `Nasi Goreng`: **Jasa**, harga 25000
   - `Es Teh`: **Barang**, harga 5000; terima stoknya 10 ke `TK1/STOCK`

2. Buka **Restaurant → Configuration**. Tambah area `Indoor`, lalu **Meja Baru**: `A1` (4 kursi) dan `A2` (2 kursi).
3. Buka **Restaurant → Tables**, pilih kasir **Kasir Depan**, lalu klik meja **A1**.

   **Hasil yang diharapkan:** pesanan `RST/2026/…` terbuka sebagai tab. Meja A1 di halaman Meja tampil terisi.

4. Di halaman Meja, buka tab browser kedua dan klik **A1** lagi.

   **Hasil yang diharapkan:** pesanan yang sama terbuka; tidak ada pesanan kedua.

5. Di pesanan:
   - klik **Nasi Goreng** 2× dan isi catatan `pedas`;
   - klik **Es Teh** 3×;
   - klik **Simpan pesanan**.

   **Hasil yang diharapkan:** perkiraan total Rp 65.000.

6. Klik **Kirim ke dapur**.

   **Hasil yang diharapkan:** satu tiket `KOT/…`. Kolom *Dikirim* terisi dan tombol menampilkan (0).

7. Coba ubah jumlah Nasi Goreng menjadi 1.

   **Hasil yang diharapkan:** saat disimpan, ditolak karena sudah dikirim ke dapur.

8. Ubah Es Teh menjadi 4, simpan, lalu **Kirim ke dapur** lagi.

   **Hasil yang diharapkan:** tiket kedua berisi **1×** Es Teh saja.

9. Buka **Restaurant → Kitchen**.

   **Hasil yang diharapkan:** kedua tiket ada di kolom **Antre**, dengan catatan "pedas" tersorot.

10. Klik **Mulai masak**, lalu **Siap saji**, lalu **Sudah disajikan**.

    **Hasil yang diharapkan:** kartu pindah kolom. Layar diperbarui sendiri setiap 10 detik.

11. Kembali ke pesanan.

    **Hasil yang diharapkan:** status masih **Berjalan**, karena makanan tersaji tidak berarti lunas. Stok Es Teh masih 10.

12. Pastikan sesi Kasir Depan terbuka, lalu klik **Tagih → Tunai 100.000 → Selesaikan**.

    **Hasil yang diharapkan:**
    - Status **Lunas**.
    - Smart Button **Transaksi POS** menampilkan nomor POS.
    - Meja A1 kosong lagi.
    - Stok Es Teh **6**.
    - Jurnal POS mencatat Rp 70.000.

13. Buat pesanan **Bawa pulang** berisi 1 Nasi Goreng. Tagih dengan **Transfer Bank** tanpa mencentang konfirmasi.

    **Hasil yang diharapkan:** muncul peringatan "Ditagih di POS (menunggu verifikasi…)" dan tombol **Batalkan** hilang.

14. Konfirmasi dana di **POS → Orders**, lalu kembali ke pesanan restoran dan klik **Periksa pembayaran**.

    **Hasil yang diharapkan:** status **Lunas**.

---

## 4. Garmen / Konveksi

1. Buka **Garment → Models → Model Baru**. Isi Kode `SRG-A`, Nama `Seragam A`, Template **Kaos Polo**, Ukuran = Ukuran, Warna = Warna. Simpan.

   **Hasil yang diharapkan:** matriks tampil dengan baris **Merah, Biru** dan kolom **S, M, L, XL**.

2. Di matriks, ketik di sel Merah-S `10`, lalu tekan **→** dan ketik `20` (Merah-M), lalu **Enter**.

   **Hasil yang diharapkan:** fokus pindah ke Biru-M. Total baris dan kolom ikut berubah.

3. Di baris **Harga / pcs**, isi kolom M dengan `90000`.

   **Hasil yang diharapkan:** total 10×85.000 + 20×90.000 = **Rp 2.650.000**.

4. Pilih pelanggan, lalu klik **Buat penawaran → Buat penawaran**.

   **Hasil yang diharapkan:** muncul pesan "Penawaran SO/… dibuat: 30 pcs". Smart Button **Pesanan Penjualan** bertambah. Buka penawarannya: di Sales ada 2 baris berstatus draf.

5. Buka pesanan penjualan tersebut.

   **Hasil yang diharapkan:** Smart Button **Perintah Produksi (0)** dan **Model Garmen**.

6. Dari model, klik **Perintah produksi**. Pilih pesanan penjualan tadi, penanggung jawab Anda, rencana Merah-S `10` dan Merah-M `20`. Simpan.
7. Klik **Tandai direncanakan**. Isi *Tambah selesai* Merah-S `11`.

   **Hasil yang diharapkan:** tombol **Catat progres** nonaktif dengan pesan "melebihi rencana".

8. Ubah menjadi `10`, Merah-M `5`, catatan `Jahit batch 1`, lalu **Catat progres**.

   **Hasil yang diharapkan:** status **Dikerjakan**, 15/30, dan riwayat bertambah.

9. Buka **Garment → Production** (tampilan Kanban).

   **Hasil yang diharapkan:**
   - Kartu berada di kolom *Dikerjakan* dengan progress bar 50%.
   - **Seret** kartu ke *Selesai*: kartu pindah.
   - Coba seret kartu lain dari *Draf* langsung ke *Selesai*: ditolak (kolom tidak menerima).
   - Pakai juga menu **Pindahkan ke…** di kartu, sebagai alternatif tanpa seret.

10. Buka stok varian Kaos Polo.

    **Hasil yang diharapkan:** **tidak** ada mutasi baru, karena produksi hanya pelacakan operasional.

---

## 5. Proyek Jasa

1. Buka **Service Projects → Projects → Proyek Baru**. Isi:
   - pelanggan;
   - judul `Instalasi Jaringan Kantor`;
   - status **Aktif**;
   - penanggung jawab Anda;
   - tanggal mulai dan tenggat;
   - (opsional) pesanan penjualan pelanggan yang sama.

   Simpan.

2. Di detail proyek:
   - tambah milestone `Survei`;
   - klik **Tugas** tiga kali untuk membuat `Survei lokasi`, `Tarik kabel`, `Konfigurasi router`, dengan penerima Anda.

3. Pada tampilan **Kanban**, seret `Tarik kabel` ke **Dikerjakan**. Pada kartu lain, ubah status lewat menu.

   **Hasil yang diharapkan:** setelah muat ulang, posisi tetap. Progres proyek berubah setelah ada tugas **Selesai**.

4. Buka proyek yang sama di dua tab. Pindahkan tugas yang sama di tab pertama, lalu di tab kedua (tanpa muat ulang).

   **Hasil yang diharapkan:** tab kedua menampilkan pesan bahwa data telah diubah pengguna lain.

5. Klik **Catat waktu**: 2 jam, tugas `Survei lokasi`, keterangan `Survei ruang server`.

   **Hasil yang diharapkan:** tercatat dengan status **Diajukan**.

6. Catat lagi untuk tanggal yang sama sebanyak **23** jam.

   **Hasil yang diharapkan:** ditolak (total harian melebihi 24 jam).

7. Buka **Timesheets → Perlu persetujuan**.

   **Hasil yang diharapkan:** catatan milik Anda **tidak** dapat Anda setujui sendiri (tombol tidak muncul).

8. Login sebagai **staff@nusa.erp** (JKT01).

   **Hasil yang diharapkan:**
   - Tidak ada tombol Proyek Baru.
   - Timesheet hanya menampilkan milik sendiri.
   - Proyek HQ tidak terlihat.

9. Sebagai admin, buka kontak pelanggan.

   **Hasil yang diharapkan:** Smart Button **Proyek (1)**. Di proyek ada Smart Button **Pelanggan**, **Pesanan Penjualan**, **Faktur**, **Tugas**, dan **Timesheet**.

---

## 6. Modul dan Isolasi

1. Nonaktifkan **Retail**, lalu cari `KPOLO-M-MRH` di layar kasir.

   **Hasil yang diharapkan:** harga kembali ke **Rp 85.000** (harga master). Aktifkan lagi: harga kembali Rp 60.000.

2. Nonaktifkan **Restaurant**.

   **Hasil yang diharapkan:** menu Restaurant hilang, dan Smart Button restoran di detail transaksi POS hilang. Aktifkan kembali.

3. Coba nonaktifkan **Sales**.

   **Hasil yang diharapkan:** ditolak, karena Garment bergantung padanya.

4. Beralih ke perusahaan **JKT01**.

   **Hasil yang diharapkan:** template, daftar harga, meja, model garmen, dan proyek HQ tidak terlihat.

5. Perkecil jendela ke ±400–800 px dan buka matriks ukuran, kanban, dan halaman Meja.

   **Hasil yang diharapkan:** tabel dan kanban dapat digulir horizontal di dalam kotaknya, tanpa scroll horizontal di halaman.

---

## Ringkasan Checklist

- [ ] Varian adalah produk biasa; kombinasi dipilih eksplisit, duplikat dilewati, dibatasi 100 per proses; produk lama tidak berubah.
- [ ] Daftar harga: kasir khusus > prioritas; produk > template; bentrok ditolak; POS menagih harga berlaku; tanpa Retail kembali ke harga master.
- [ ] Restoran: satu meja satu pesanan; kirim dapur hanya sisa yang belum terkirim; status dapur bertahap; lunas hanya lewat POS; stok berkurang sekali lewat POS.
- [ ] Garmen: matriks keyboard, harga per ukuran, penawaran Sales dibuat sekali; progres dibatasi rencana; produksi tanpa mutasi stok.
- [ ] Proyek: kanban tersimpan, konflik versi terdeteksi, batas 24 jam, tidak menyetujui milik sendiri, Smart Button nyata.
- [ ] Ketergantungan modul, isolasi perusahaan, dan tampilan layar sempit.
