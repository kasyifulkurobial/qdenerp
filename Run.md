# Panduan Menjalankan Nusa ERP (Run Guide)

Dokumen ini berisi panduan lengkap langkah demi langkah untuk menginstalasi, mengonfigurasi, dan menjalankan platform **Nusa ERP** (Modular Monolith ERP untuk UMKM/Bisnis Indonesia) di lingkungan lokal Anda.

---

## 1. Prasyarat Sistem (Prerequisites)

Pastikan lingkungan komputer Anda telah terpasang:

1. **Node.js**: Versi `20.x` atau lebih baru (LTS direkomendasikan).
   ```bash
   node -v
   ```
2. **PNPM**: Versi `9.x` (Package manager resmi monorepo).
   ```bash
   corepack enable
   corepack prepare pnpm@9.15.5 --activate
   # atau pasang global:
   npm install -g pnpm
   ```
3. **Database PostgreSQL 16**:
   - Bisa menggunakan **Docker Compose** bawaan proyek (sangat direkomendasikan), atau
   - Instalasi PostgreSQL lokal pada port `5432`.

---

## 2. Struktur Port & Layanan

| Layanan | Teknologi | URL / Alamat Lokal | Keterangan |
| :--- | :--- | :--- | :--- |
| **Frontend Web** | Vue 3 + Vuetify + Vite | `http://localhost:3000` | Antarmuka pengguna (Sage & Ivory UI, Workspace Desktop) |
| **Backend Core API** | NestJS + Prisma ORM | `http://localhost:4000/api/v1` | Server REST API, Otentikasi, dan Modul Bisnis |
| **Health Check** | NestJS Terminus | `http://localhost:4000/api/v1/health` | Status kesiapan database & server |
| **Database** | PostgreSQL 16 | `localhost:5432` | Nama database: `nusa_erp` |
| **Prisma Studio** | Prisma Web GUI | `http://localhost:5555` | *Opsional*: Viewer data tabel interaktif |

---

## 3. Konfigurasi Environment (`.env`)

Salin file contoh konfigurasi `.env.example` menjadi `.env` pada root direktori:

```bash
cp .env.example .env
```

Pastikan isi `.env` sesuai dengan konfigurasi PostgreSQL Anda:

```env
# ==========================================
# Nusa ERP Environment Configuration
# ==========================================

NODE_ENV=development
PORT=4000
API_PREFIX=api/v1

# Konfigurasi Database PostgreSQL
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=nusa_erp
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/nusa_erp?schema=public"

# Konfigurasi Frontend Client
VITE_API_BASE_URL="http://localhost:4000/api/v1"
VITE_APP_NAME="Nusa ERP"
```

---

## 4. Menjalankan Database PostgreSQL

### Pilihan A: Menggunakan Docker Compose (Direkomendasikan)
Jika Anda memiliki Docker terpasang:
```bash
docker compose up -d
```
Container `nusa-erp-postgres` akan otomatis berjalan di latar belakang pada port `5432`.

### Pilihan B: Menggunakan PostgreSQL Lokal
Pastikan service PostgreSQL lokal Anda aktif, dan buat database bernama `nusa_erp`:
```sql
CREATE DATABASE nusa_erp;
```

---

## 5. Instalasi Dependensi & Setup Skema Database

Jalankan perintah berikut di root direktori proyek:

```bash
# 1. Pasang seluruh dependensi workspace
pnpm install

# 2. Build paket shared core-manifest terlebih dahulu
pnpm build:manifest

# 3. Sinkronkan skema Prisma ke database PostgreSQL
pnpm db:push

# 4. Generate Prisma Client
pnpm db:generate
```

> **Catatan Penting**: Seeding data awal (Akun Admin, Akun Staf, Data Master Perusahaan HQ & Cabang, Kategori, Satuan UoM, Kontak Pelanggan/Vendor, Produk, Pipeline CRM, dan Transaksi Penjualan) akan **dieksekusi secara otomatis oleh `BootstrapService`** ketika Backend API pertama kali dijalankan.

---

## 6. Menjalankan Aplikasi (Mode Development)

Buka **2 terminal terpisah**:

### Terminal 1: Jalankan Backend API (Port 4000)
```bash
pnpm dev:api
```
*Tunggu hingga muncul pesan:*
```
[NusaERP-Bootstrap] Nusa ERP Core API is running on: http://localhost:4000/api/v1
```

### Terminal 2: Jalankan Frontend Web (Port 3000)
```bash
pnpm dev:web
```
*Tunggu hingga muncul pesan:*
```
  VITE v6.x.x  ready in ... ms
  ➜  Local:   http://localhost:3000/
```

Buka peramban (browser) dan akses: **`http://localhost:3000`**

---

## 7. Kredensial Login Bawaan (Default Accounts)

Gunakan akun demo berikut untuk masuk ke aplikasi:

### 1. Akun Super Administrator (Akses Penuh Seluruh Modul)
- **Email**: `admin@nusa.erp`
- **Password**: `Admin123!`
- **Role**: `system-admin`
- **Akses**: Pengguna, Perusahaan, Pasang/Lepas Modul, Konfigurasi Sistem, CRM, Produk, Kontak, dan Penjualan (Quotations & Sales Orders).

### 2. Akun Staf Operasional (Akses Terbatas/Operasional)
- **Email**: `staff@nusa.erp`
- **Password**: `Staff123!`
- **Role**: `employee`
- **Akses**: Operasional harian (Melihat kontak, membuat prospek CRM, melihat katalog produk, membuat draf penawaran).

---

## 8. Modul & Fitur yang Dapat Dicoba Langsung

1. **Workspace Desktop & Tab Navigasi**:
   - Membuka modul dari **App Launcher** (ikon grid 9 titik di pojok kiri atas).
   - Multi-tab taskbar: Membuka beberapa dokumen sekaligus tanpa kehilangan progres pekerjaan.
2. **Manajemen Kontak (`/contacts`)**:
   - Direktori pelanggan dan vendor dengan filter tipe entitas (Personal / Perusahaan) dan tagging kontak.
3. **Produk & Satuan Ukuran (`/products`)**:
   - Katalog produk, hierarki kategori, dan manajemen konversi UoM (Satuan Ukuran).
4. **CRM & Funnel Penjualan (`/crm`)**:
   - Manajemen Leads, konversi prospek ke kontak resmi, dan Pipeline Kanban board interaktif.
5. **Manajemen Penjualan (`/sales`)**:
   - **Sales Overview** (`/sales/overview`): Ringkasan metriks omzet dan performa penawaran.
   - **Penawaran Harga** (`/sales/quotations`): Pembuatan draf penawaran harga dengan snapshot harga & diskon.
   - **Pesanan Penjualan** (`/sales/orders`): Konfirmasi penawaran menjadi Sales Order resmi dengan nomor urut atomik (`SO/2026/000001`).
   - **Laporan Penjualan** (`/sales/reports`): Tingkat konversi (win rate) dan omzet terkonfirmasi.

---

## 9. Menjalankan Skrip Pengujian Otomatis (Testing)

Semua modul dilengkapi dengan suite pengujian End-to-End (E2E) dan validasi unit:

```bash
# 1. Menjalankan pengujian E2E Modul Penjualan (Phase 8 Sales)
node apps/api/test/sales.e2e.mjs

# 2. Menjalankan pengujian E2E Modul CRM (Phase 7 CRM)
node apps/api/test/crm.e2e.mjs

# 3. Menjalankan pengujian E2E Modul Produk & UoM
node apps/api/test/products.e2e.mjs

# 4. Menjalankan pengujian E2E Modul Kontak
node apps/api/test/contacts.e2e.mjs

# 5. Menjalankan pengujian E2E Modul Registry & Autentikasi RBAC
node apps/api/test/modules.e2e.mjs
node apps/api/test/auth-rbac.e2e.mjs

# 5b. Pengujian E2E Modul Inventory (Phase 10) — WAJIB memakai database terisolasi
#     (suite menolak berjalan jika DATABASE_URL tidak berakhiran _test)
createdb -U postgres nusa_erp_test
cd apps/api
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test" npx prisma db push --skip-generate
npx nest build
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test" PORT=4100 node dist/main.js   # terminal terpisah
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test" API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory.e2e.mjs
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test" API_URL=http://127.0.0.1:4100/api/v1 node --test test/invoicing.e2e.mjs   # Phase 11 (butuh nest build)
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test" API_URL=http://127.0.0.1:4100/api/v1 node --test test/accounting.e2e.mjs  # Phase 12 (butuh nest build)
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test" API_URL=http://127.0.0.1:4100/api/v1 node --test test/pos.e2e.mjs  # Phase 13 (butuh nest build)
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test" API_URL=http://127.0.0.1:4100/api/v1 node --test test/umkm.e2e.mjs  # Phase 14 (butuh nest build)
node --test test/licensing.unit.mjs   # Phase 15, tanpa API/database (butuh nest build)
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test" node --test test/licensing.e2e.mjs  # Phase 15: menjalankan API sendiri di port 4110
cd ../..

# 6. Menjalankan pengecekan tipe TypeScript (Typecheck) di seluruh monorepo
pnpm typecheck

# 7. Membangun bundle produksi (Production Build)
pnpm build
```

---

## 10. Manajemen Database via GUI (Prisma Studio)

Jika Anda ingin melihat atau menginspeksi data PostgreSQL langsung di browser:
```bash
pnpm db:studio
```
Buka browser pada: `http://localhost:5555`.

---

## 11. Pemecahan Masalah Umum (Troubleshooting)

### Port 4000 atau 3000 Sudah Terpakai
Jika terminal memberitahukan bahwa port sedang digunakan (`EADDRINUSE`):
- Cari proses yang menggunakan port tersebut:
  - Windows: `netstat -ano | findstr :4000` lalu `taskkill /PID <PID> /F`
  - Linux/Mac: `lsof -i :4000` lalu `kill -9 <PID>`

### Error `EPERM: operation not permitted` saat `prisma generate` di Windows
Jika muncul error permission pada file `query_engine-windows.dll.node`:
- Hentikan proses backend API terlebih dahulu sebelum menjalankan perintah Prisma, kemudian jalankan kembali.

### Memeriksa Log API & Diagnostik
- Akses endpoint health check: `http://localhost:4000/api/v1/health`
- Endpoint ini memverifikasi koneksi database PostgreSQL, alokasi memori heap, dan modul-modul aktif.
