# Nusa ERP — Strategi Multi-Tenancy & Isolasi Data

## 1. Latar Belakang Kebutuhan Bisnis Indonesia
Pelaku usaha di Indonesia sering memiliki struktur:
1. **Satu Akun/Grup Usaha (Tenant)** yang mengelola beberapa badan hukum (PT, CV, Toko/Cabang).
2. **Kebutuhan Self-Hosted**: Banyak UMKM atau perusahaan yang ingin menjalankan sistem di server internal tanpa ketergantungan cloud.
3. **Kebutuhan Cloud SaaS**: UMKM mikro yang ingin sistem siap pakai tanpa repot mengelola server.

Nusa ERP dirancang untuk mendukung **kedua model** tersebut sejak baris kode pertama.

## 2. Struktur Hirarki Data

```text
Tenant (Penyewa Utama / Akun Langganan)
  └── Company (Entitas Hukum / Cabang / Gudang)
        ├── Master Data (Produk, Mitra Bisnis, Akun Perkiraan)
        └── Transaksi (Invoice, Pesanan, Jurnal)
```

## 3. Tingkatan Isolasi Data

### A. Lapisan Database (Schema Discriminator)
Setiap entitas bisnis dan catatan audit di database PostgreSQL wajib memiliki kolom referensi:
- `tenantId` (String / UUID)
- `companyId` (String / UUID opsional untuk data tingkat cabang)

### B. Prisma Middleware / Interceptor
NestJS menyematkan `TenantContext` ke dalam setiap request yang masuk melalui HTTP header atau token JWT. `PrismaService` dan repository otomatis menginjeksi klausa:
```sql
WHERE "tenantId" = :activeTenantId
```
sehingga query dari satu tenant tidak mungkin secara tidak sengaja membaca atau mengubah data milik tenant lain.

### C. Isolasi Multi-Company
Pengguna dalam satu tenant dapat memiliki hak akses berbeda per cabang (`companyId`). Sistem navigasi dan formulir transaksi menyaring data secara dinamis berdasarkan entitas cabang yang sedang aktif di `ContextualTopbar`.
