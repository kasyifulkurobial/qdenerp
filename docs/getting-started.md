# Nusa ERP — Panduan Memulai (Getting Started)

## 1. Prasyarat Sistem
- **Node.js**: Versi 20.x atau 22.x LTS (disarankan v22.19+)
- **PNPM**: Versi 9.x (`npm install -g pnpm@9.15.5`)
- **Docker & Docker Compose**: Untuk menjalankan instance database PostgreSQL lokal
- **Git**: Versi 2.40+

## 2. Instalasi Dependensi Monorepo
Jalankan perintah instalasi dari direktori root:

```bash
pnpm install
```

## 3. Menjalankan Database PostgreSQL (Docker Compose)
Mulai kontainer database PostgreSQL 16:

```bash
docker compose up -d
```

Salin variabel lingkungan dari `.env.example`:

```bash
cp .env.example .env
```

Sinkronkan skema database dengan Prisma:

```bash
pnpm db:generate
pnpm db:push
```

## 4. Menjalankan Aplikasi dalam Mode Pengembangan

### Menjalankan Backend (NestJS Core API)
```bash
pnpm dev:api
```
Akses health endpoint di browser:
- `http://localhost:4000/api/v1/health`
- `http://localhost:4000/api/v1/health/modules`

### Menjalankan Frontend (Vue 3 + Vuetify 3)
Di terminal baru:
```bash
pnpm dev:web
```
Buka browser di:
- `http://localhost:3000`

## 5. Pemeriksaan Kualitas & Validasi Kode

```bash
# Validasi tipe TypeScript di seluruh workspace
pnpm typecheck

# Build seluruh paket (Core Manifest, API, Web)
pnpm build
```
