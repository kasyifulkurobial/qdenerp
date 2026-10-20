# Panduan Pengujian Manual Nusa ERP (Fase 1 — Fase 8)
## Manual User Acceptance & End-to-End UI Testing Guide

Panduan ini disusun secara berurutan (*step-by-step*) untuk memandu pengujian manual langsung di antarmuka web (browser) dari **Fase 1 sampai Fase 8**.

---

## Prasyarat Pengujian

1. Backend API aktif di `http://localhost:4000/api/v1` (`pnpm dev:api`).
2. Frontend Web Client aktif di `http://localhost:3000` (`pnpm dev:web`).
3. Database PostgreSQL telah tersinkronisasi (`pnpm db:push`).
4. Buka peramban (Google Chrome, Firefox, atau Edge) di: **`http://localhost:3000`**.

---

## FASE 1: AUTENTIKASI & KONTROL HAK AKSES (RBAC)

**Tujuan**: Memastikan alur login dengan HttpOnly cookie, pemisahan hak akses antara Super Admin dan Staf, serta keamanan sesi.

### Skenario 1.1: Login Gagal (Validasi Kredensial Salah)
1. Akses halaman login: `http://localhost:3000/login`.
2. Masukkan email: `admin@nusa.erp` dan password salah: `Salah123!`.
3. Klik tombol **Masuk ke Sistem**.
4. **Hasil yang Diharapkan**:
   - Muncul pesan error/alert merah yang jelas: *"Kredensial tidak valid"*.
   - Halaman tetap di `/login` dan pengguna tidak diarahkan ke dalam aplikasi.

### Skenario 1.2: Login Sukses sebagai Super Administrator
1. Masukkan email: `admin@nusa.erp` dan password: `Admin123!`.
2. Klik tombol **Masuk ke Sistem**.
3. **Hasil yang Diharapkan**:
   - Berhasil dialihkan ke halaman utama Desktop Workspace (`/`).
   - Di pojok kanan atas, terlihat nama **Budi Pratama (Super Admin)** dan nama perusahaan aktif **Kantor Pusat (HQ)**.
   - Ikon profil menampilkan avatar dan role `system-admin`.

### Skenario 1.3: Uji Pembatasan Hak Akses (Staf Operasional)
1. Klik menu profil di pojok kanan atas $\rightarrow$ pilih **Keluar (Logout)**.
2. Login kembali menggunakan akun staf:
   - Email: `staff@nusa.erp`
   - Password: `Staff123!`
3. Coba akses menu Administrasi Pengguna secara langsung via URL: `http://localhost:3000/admin/users`.
4. **Hasil yang Diharapkan**:
   - Pengguna ditolak (dialihkan atau muncul halaman peringatan hak akses/403) karena role `employee` tidak memiliki izin `users.read`.
5. Logout kembali dan login kembali sebagai `admin@nusa.erp` untuk melanjutkan pengujian fase berikutnya.

---

## FASE 2: MULTI-TENANT & ISOLASI PERUSAHAAN (COMPANY SWITCHING)

**Tujuan**: Memastikan data terisolasi secara ketat antar entitas bisnis (HQ vs Cabang JKT01) dan peralihan perusahaan bekerja instan tanpa reload browser.

### Skenario 2.1: Peralihan Perusahaan Aktif (Company Switcher)
1. Perhatikan dropdown perusahaan di **pojok kiri atas**, tepat di bawah tulisan **ERP Workspace** (saat ini bertuliskan `PT Nusa Teknologi Mandiri (Pusat) ∨`).
2. Klik nama perusahaan tersebut $\rightarrow$ menu dropdown akan terbuka menampilkan daftar entitas bisnis.
3. Pilih **Cabang Jakarta Barat** (Kode: `JKT01`).
4. **Hasil yang Diharapkan**:
   - Teks di pojok kiri atas seketika berganti menjadi *Cabang Jakarta Barat* tanpa reload browser.
   - Konteks perusahaan aktif langsung berpindah ke `JKT01`.
   - Data kontak, produk, dan transaksi kini terisolasi hanya untuk cabang tersebut.
5. Klik kembali dropdown tersebut dan pilih **PT Nusa Teknologi Mandiri (Pusat)** (Kode: `HQ`) agar data seed pengujian kembali lengkap.

### Skenario 2.2: Manajemen Perusahaan (Admin)
1. Klik **App Launcher** (ikon kotak 9 titik di kiri atas).
2. Pilih **Pengaturan / Perusahaan** (atau akses `http://localhost:3000/admin/companies`).
3. **Hasil yang Diharapkan**:
   - Tampil daftar perusahaan: *Kantor Pusat (HQ)* dan *Cabang Jakarta Barat (JKT01)*.
   - Tersedia tombol untuk menambah entitas perusahaan baru.

---

## FASE 3: MODULE REGISTRY & KATALOG APLIKASI

**Tujuan**: Menguji pasang/lepas modul secara modular (*loose coupling*) dan proteksi ketergantungan (*reverse dependency protection*).

### Skenario 3.1: Membuka Katalog Aplikasi (Apps Catalog)
1. Buka **App Launcher** $\rightarrow$ klik **Katalog Aplikasi** (`/admin/apps`).
2. **Hasil yang Diharapkan**:
   - Tampil kartu-kartu aplikasi modular: *Contacts*, *Products*, *CRM*, *Sales*, *Inventory*, *Purchase*, dll.
   - Modul memiliki badge status: **Terpasang (Installed)** atau **Tersedia (Available)**.

### Skenario 3.2: Uji Proteksi Ketergantungan Modul
1. Cari kartu modul **Contacts**.
2. Modul Contacts merupakan modul fondasi yang dibutuhkan oleh modul *Sales* dan *Products*.
3. Jika Anda mencoba menonaktifkan Contacts saat modul Sales masih aktif:
4. **Hasil yang Diharapkan**:
   - Sistem memblokir aksi penonaktifan dan memunculkan pesan peringatan bahwa Contacts masih dibutuhkan oleh modul turunan (Sales/Products).

---

## FASE 4: BUSINESS DESKTOP WORKSPACE & TOPBAR NAVIGASI

**Tujuan**: Memastikan filosofi UI *Business Operating System* (tanpa sidebar permanen, tab dokumen independen, dan breadcrumb navigasi).

### Skenario 4.1: Pengoperasian Tab Dokumen (Workspace Desktop Tabs)
1. Buka App Launcher $\rightarrow$ pilih **Contacts** $\rightarrow$ tab baru *"Semua Kontak"* terbuka di taskbar atas.
2. Buka App Launcher $\rightarrow$ pilih **Products** $\rightarrow$ tab baru *"Semua Produk"* terbuka berdampingan.
3. Buka App Launcher $\rightarrow$ pilih **Sales** $\rightarrow$ tab baru *"Ikhtisar Penjualan"* terbuka.
4. Klik tab *Semua Kontak*, lalu klik tab *Semua Produk*.
5. **Hasil yang Diharapkan**:
   - Konten halaman berpindah secara instan tanpa melakukan refresh browser penuh.
   - Status input form di masing-masing tab tidak hilang saat beralih tab.
6. Klik ikon silang `(X)` pada salah satu tab untuk menutupnya. Tab tertutup dengan animasi halus.

---

## FASE 5: MANAJEMEN KONTAK (PELANGGAN & VENDOR)

**Tujuan**: Menguji pencatatan mitra bisnis, klasifikasi Pelanggan/Vendor, format alamat multi-line, dan siklus arsip.

### Skenario 5.1: Membuat Kontak Pelanggan Baru
1. Akses menu **Kontak** (`/contacts`).
2. Klik tombol **+ Tambah Kontak**.
3. Isi data form modal:
   - **Tipe Kontak**: Perusahaan (Company)
   - **Nama Kontak**: `PT Nusantara Solusi Digital`
   - **Email**: `procurement@nusantara-solusi.co.id`
   - **Telepon**: `021-5558899`
   - **Klasifikasi**: Centang **Pelanggan (Customer)**
   - **Alamat Jalan**: `Gedung Graha Nusa Lt. 5, Jl. Sudirman Kav. 12`
   - **Kota**: `Jakarta Selatan`
4. Klik tombol **Simpan Kontak**.
5. **Hasil yang Diharapkan**:
   - Kontak baru langsung muncul di tabel utama.
   - Muncul badge hijau `Pelanggan` pada baris kontak tersebut.

### Skenario 5.2: Filter dan Pencarian Kontak
1. Pada search bar, ketik `Nusantara`.
   - Tabel otomatis terfilter menampilkan `PT Nusantara Solusi Digital`.
2. Klik filter preset **Pelanggan** di toolbar filter atas.
   - Menampilkan semua kontak bertipe pelanggan.
3. Klik filter preset **Vendor**.
   - Menampilkan kontak yang ditandai sebagai pemasok/vendor.

---

## FASE 6: PRODUK, KATEGORI & SATUAN UKURAN (UoM)

**Tujuan**: Menguji katalog barang, SKU unik, validasi satuan ukuran (UoM) yang kompatibel, dan presisi harga desimal.

### Skenario 6.1: Meninjau Satuan Ukuran (UoM) & Kategori
1. Buka App Launcher $\rightarrow$ pilih **Products** $\rightarrow$ navigasi topbar ke **Satuan Ukuran (UoM)** (`/products/uom`).
2. Perhatikan grup kategori satuan:
   - *Unit*: Pieces (Pcs), Lusin (Dzn), Box
   - *Weight*: Kilogram (kg), Gram (g)
3. Kembali ke katalog produk (`/products`).

### Skenario 6.2: Membuat Produk Baru yang Siap Dijual
1. Klik tombol **+ Tambah Produk Baru**.
2. Isi data produk:
   - **Nama Produk**: `Meja Kerja Kayu Jati Minimalis`
   - **Referensi Internal (SKU)**: `DSK-JTI-001`
   - **Tipe Produk**: Barang Fisik (Storable Product)
   - **Satuan Dasar (Base UoM)**: `Pieces (Pcs)`
   - **Harga Jual (Sale Price)**: `1.750.000`
   - **Opsi Penjualan**: Pastikan opsi **Dapat Dijual (Can be Sold)** dalam keadaan aktif (centang).
3. Klik **Simpan Produk**.
4. **Hasil yang Diharapkan**:
   - Produk tersimpan dengan rapi di daftar katalog.
   - Format harga tampil dalam Rupiah yang presisi: `Rp 1.750.000`.

---

## FASE 7: CRM (LEADS, PELUANG & PIPELINE KANBAN)

**Tujuan**: Menguji siklus prospek bisnis, tahapan penjualan (*deal stages*), papan Kanban interaktif, serta konversi prospek ke kontak resmi.

### Skenario 7.1: Meninjau Ikhtisar CRM (CRM Overview)
1. Akses menu **CRM** $\rightarrow$ **Overview** (`/crm/overview`).
2. Perhatikan kartu metriks: *Total Leads*, *Peluang Aktif*, *Estimasi Nilai Funnel*, dan *Peluang Menang (Won)*.

### Skenario 7.2: Membuat Lead Baru
1. Masuk ke menu **Leads** (`/crm/leads`).
2. Klik **+ Tambah Prospek**.
3. Isi data:
   - **Judul Prospek**: `Pengadaan Perabot Kantor Baru 20 Unit`
   - **Nama Kontak / PIC**: `Bapak Hendra Gunawan`
   - **Nama Perusahaan**: `PT Mega Sarana Abadi`
   - **Email**: `hendra@megasarana.com`
   - **Estimasi Nilai**: `35.000.000`
   - **Prioritas**: `High`
4. Klik **Simpan**. Prospek baru muncul di daftar.

### Skenario 7.3: Konversi Lead Menjadi Peluang (Opportunity)
1. Pada baris prospek `Pengadaan Perabot Kantor Baru 20 Unit`, klik tombol aksi **Konversi** (ikon panah/transfer).
2. Di modal konversi, pilih opsi:
   - *Buat Kontak Pelanggan Baru Secara Otomatis*.
   - *Pindahkan ke Tahapan Pipeline*: `Kualifikasi (Qualification)`.
3. Klik **Konfirmasi Konversi**.
4. **Hasil yang Diharapkan**:
   - Status Lead berubah menjadi `CONVERTED`.
   - Pelanggan otomatis tercatat di master Contacts.
   - Dokumen Peluang baru otomatis terbentuk di Pipeline CRM.

### Skenario 7.4: Papan Pipeline Kanban
1. Masuk ke menu **CRM** $\rightarrow$ **Pipeline** (`/crm/pipeline`).
2. Tampil kolom-kolom tahapan: *Baru (New)*, *Kualifikasi (Qualified)*, *Proposal*, *Negosiasi*, *Menang (Won)*.
3. Kartu peluang `Pengadaan Perabot Kantor Baru 20 Unit` berada di kolom *Kualifikasi*.
4. Buka detail peluang tersebut, ubah tahapannya menjadi *Proposal*, atau tandai sebagai **Menang (Won)**.

---

## FASE 8: MANAJEMEN PENJUALAN (SALES MANAGEMENT)

**Tujuan**: Menguji alur komersial lengkap: Pembuatan Penawaran (*Quotation*), baris item produk, perhitungan diskon & total, nomor urut aman (`SO/YYYY/XXXXXX`), konfirmasi pesanan (*Sales Order*), pembatalan dengan alasan wajib, dan laporan omzet.

### Skenario 8.1: Membuat Penawaran Harga Baru (Draft Quotation)
1. Akses menu **Sales** $\rightarrow$ pilih **Quotations** (`/sales/quotations`).
2. Klik tombol **Buat Penawaran Baru** (atau via URL `/sales/quotations/new`).
3. Pada halaman form penawaran:
   - **Pelanggan**: Pilih `PT Nusantara Solusi Digital` (atau kontak yang dibuat di Fase 5).
   - **Peluang CRM**: (Opsional) Tautkan ke peluang yang telah dibuat di Fase 7.
   - **Tanggal Penawaran**: Hari ini.
   - **Masa Berlaku**: 30 hari ke depan.
4. Pada tabel **Rincian Item Produk & Jasa**:
   - Pada baris #1, buka dropdown **Pilih Produk** $\rightarrow$ pilih `Meja Kerja Kayu Jati Minimalis` (atau `Kursi Kantor Ergonomis`).
   - Perhatikan bahwa SKU, nama produk, satuan (`Pcs`), dan harga satuan otomatis terisi dari master data produk.
   - Ubah **Kuantitas** menjadi: `4`.
   - Ubah **Diskon (%)** menjadi: `10`.
   - Klik **Tambah Baris Produk** untuk menambah baris #2:
   - Pilih produk kedua atau masukkan item lain dengan kuantitas `2`.
5. Perhatikan kotak **Ringkasan Finansial** di sebelah kanan:
   - *Subtotal Kotor* terhitung otomatis.
   - *Total Diskon* terhitung otomatis sesuai persentase.
   - *Total Bersih* terhitung akurat dalam format Rupiah tanpa bug floating-point.
6. Klik tombol **Simpan Draf**.
7. **Hasil yang Diharapkan**:
   - Dokumen tersimpan dan terbuka di tab detail dengan nomor urut resmi: `SO/2026/000004` (atau nomor urut berikutnya).
   - Status ribbon menampilkan pita alur: **Draft Penawaran** dalam keadaan aktif (warna hijau sage lembut).
   - Tampil kartu snapshot pelanggan dengan alamat dan rincian item.

### Skenario 8.2: Mengirim Penawaran ke Pelanggan (Mark as Sent)
1. Pada halaman detail penawaran yang baru dibuat, perhatikan tombol aksi di kanan atas.
2. Klik tombol **Tandai Terkirim** (ikon pesawat kertas).
3. **Hasil yang Diharapkan**:
   - Status dokumen berubah menjadi **SENT** (Penawaran Terkirim).
   - Status bar berpindah ke tahap ke-2: *Penawaran Terkirim*.
   - Dokumen tetap dapat diedit jika pelanggan mengajukan negosiasi harga.

### Skenario 8.3: Konfirmasi Menjadi Pesanan Penjualan Resmi (Confirmed Sales Order)
1. Pelanggan menyetujui penawaran harga.
2. Klik tombol **Konfirmasi Pesanan Resmi** (ikon centang stempel).
3. Muncul dialog konfirmasi: *"Apakah Anda yakin ingin mengonfirmasi dokumen ini menjadi Pesanan Penjualan resmi?"*.
4. Klik **Konfirmasi Sekarang**.
5. **Hasil yang Diharapkan**:
   - Status dokumen berubah menjadi **CONFIRMED**.
   - Status bar berpindah ke tahap ke-3: *Pesanan Dikonfirmasi*.
   - Dokumen terkunci (tombol edit hilang) untuk mencegah manipulasi data komersial yang telah disepakati.
   - Catatan audit mencatat waktu konfirmasi secara presisi.

### Skenario 8.4: Pembatalan Pesanan dengan Alasan Wajib (Cancellation)
1. Buka salah satu penawaran draf atau buat penawaran uji coba baru.
2. Pada halaman detail atau daftar, klik tombol **Batalkan** (ikon silang merah).
3. Muncul modal **Batalkan Dokumen Penjualan**:
   - Coba klik tombol konfirmasi pembatalan tanpa mengisi teks.
   - Sistem menolak: *"Alasan pembatalan wajib diisi untuk catatan audit (minimal 5 karakter)"*.
   - Masukkan alasan: `Klien membatalkan proyek karena efisiensi anggaran 2026`.
   - Klik **Konfirmasi Pembatalan**.
4. **Hasil yang Diharapkan**:
   - Status dokumen seketika berubah menjadi **CANCELLED**.
   - Pita alur kerja berubah menjadi spanduk merah berisikan label *DIBATALKAN* beserta kutipan alasan pembatalan.
   - Dokumen tidak dapat dikonfirmasi atau diedit lagi (status terminal yang aman).

### Skenario 8.5: Meninjau Laporan & Metriks Penjualan (Sales Reporting)
1. Masuk ke menu **Sales** $\rightarrow$ **Overview** (`/sales/overview`).
   - Metriks langsung teragregasi:
     - Kartu *Draft Penawaran*: Jumlah draf aktif.
     - Kartu *Penawaran Terkirim*: Total nominal penawaran yang sedang dipertimbangkan klien.
     - Kartu *Pesanan Terkonfirmasi*: Total omzet penjualan resmi (Rupiah).
     - Kartu *Dibatalkan*: Jumlah dokumen gagal/dibatalkan.
   - Tabel *Dokumen Penjualan Terbaru* menampilkan transaksi terakhir dengan tautan cepat ke rincian dokumen.
2. Masuk ke menu **Sales** $\rightarrow$ **Laporan Penjualan** (`/sales/reports`).
   - Tampil indikator **Tingkat Konversi (Win Rate %)** dan rasio pembatalan komersial secara transparan.

---

## Ringkasan Checklist Pengujian

| Fase | Fitur yang Diuji | Status Verifikasi |
| :---: | :--- | :---: |
| **Fase 1** | Autentikasi HttpOnly, Validasi Password, Role-Based Access Control | [ ] Berhasil |
| **Fase 2** | Multi-Tenancy, Switch Kantor Pusat $\leftrightarrow$ Cabang JKT01 | [ ] Berhasil |
| **Fase 3** | Katalog Aplikasi Modular, Pasang/Lepas Modul, Proteksi Dependensi | [ ] Berhasil |
| **Fase 4** | Business Desktop Tabs, Zero-Sidebar Navigasi, App Launcher | [ ] Berhasil |
| **Fase 5** | Tambah Kontak Perusahaan/Personal, Tagging Pelanggan/Vendor, Pencarian | [ ] Berhasil |
| **Fase 6** | Katalog Produk, SKU Unik, Validasi Kompatibilitas UoM, Presisi Desimal | [ ] Berhasil |
| **Fase 7** | Leads CRM, Konversi Prospek ke Kontak, Pipeline Kanban Board, Aktivitas | [ ] Berhasil |
| **Fase 8** | Penawaran (Quotation), Baris Produk, Diskon %, Konfirmasi SO, Pembatalan, Laporan | [ ] Berhasil |
