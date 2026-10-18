# Nusa ERP — Arsitektur Sistem & Gambaran Umum

## 1. Visi Produk
Nusa ERP adalah platform Enterprise Resource Planning independen yang dirancang khusus untuk memenuhi dinamika bisnis di Indonesia, dimulai dari Usaha Mikro, Kecil, dan Menengah (UMKM) hingga skala menengah (*mid-market*).

Sistem ini terinspirasi oleh filosofi modularitas Odoo, namun dibangun **100% dari nol** tanpa menyalin kode, framework, atau UI Odoo.

## 2. Model Arsitektur: Modular Monolith
Nusa ERP mengadopsi pola **Modular Monolith**:
- **Bukan Microservices**: Menghindari kompleksitas jaringan, distributed transaction, dan latensi antar layanan yang berlebihan untuk skala UMKM.
- **Bukan Monolit Tradisional Tanpa Batas**: Setiap kapabilitas bisnis diisolasi sebagai modul independen yang berkomunikasi melalui *service contract* dan *event bus* yang terdefinisi.
- **Isolasi Database**: Setiap modul hanya boleh mengakses tabel miliknya secara langsung. Komunikasi lintas modul dilakukan melalui API/Service Core, bukan *foreign direct join*.

```mermaid
graph TD
    Client["Klien Web (Vue 3 + Vuetify 3)"]
    API["NestJS API Gateway & Core Engine"]
    
    subgraph CoreEngine ["ERP Core Engine"]
        Registry["Module Manifest Registry"]
        TenantCtx["Tenant & Company Interceptor"]
        AuthCtx["Security & Permission Guard"]
        PrismaService["Prisma ORM Client"]
    end
    
    subgraph BusinessModules ["Business Modules (Logical Boundary)"]
        SysMod["core.system (Phase 1)"]
        FutureSales["sales (Phase 2+)"]
        FutureInv["inventory (Phase 2+)"]
        FutureFin["accounting (Phase 2+)"]
    end
    
    DB[(PostgreSQL 16 Multi-Tenant)]

    Client -->|REST API / WebSocket| API
    API --> CoreEngine
    CoreEngine --> BusinessModules
    CoreEngine --> DB
```

## 3. Batasan ERP Core vs Modul Bisnis
| Komponen | Tanggung Jawab |
| :--- | :--- |
| **ERP Core** | Autentikasi, Tenant context, Multi-company context, Manifest Registry, Navigasi Dinamis, Audit logging, Database connection. |
| **Business Modules** | Logika proses bisnis khusus (Penjualan, Pembelian, Persediaan, Keuangan). Modul mendaftarkan diri via `ModuleManifest`. |

## 4. Model Edisi: Community vs Enterprise
- **Community Edition**: Modul bisnis esensial berlisensi terbuka (*open-source*), cocok untuk UMKM mandiri.
- **Enterprise Edition**: Modul lanjutan dengan fitur kepatuhan perpajakan Indonesia (e-Faktur, PPh/PPN), multi-cabang terintegrasi, dan konsolidasi finansial.
- Kedua edisi menggunakan **kontrak manifest yang identik**, memastikan upgrade dari Community ke Enterprise berjalan mulus tanpa migrasi arsitektur ulang.
