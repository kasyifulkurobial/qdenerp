# Nusa ERP — Kontrak Manifest Modul

## 1. Filosofi Modul
Modul bisnis di Nusa ERP adalah unit mandiri yang mendefinisikan dirinya sendiri melalui objek **ModuleManifest**. Sistem Core membaca manifest untuk:
1. Menentukan menu navigasi mana yang harus ditampilkan kepada pengguna.
2. Memeriksa izin (*permission codes*) yang dibutuhkan.
3. Memastikan dependensi antar modul terpenuhi sebelum sebuah modul diaktifkan.

## 2. Struktur Schema `ModuleManifest`

```typescript
export interface ModuleManifest {
  id: string;                      // Unik, contoh: "core.system", "trade.sales"
  name: string;                    // Nama ramah pengguna, contoh: "Manajemen Penjualan"
  version: string;                 // Format SemVer, contoh: "1.0.0"
  summary: string;                 // Deskripsi singkat 1 baris
  description?: string;            // Penjelasan lengkap kapabilitas modul
  author: string;                  // Nama pembuat / entitas
  edition: 'community' | 'enterprise'; // Kategori edisi lisensi
  category:                        // Klasifikasi fungsional
    | 'core'
    | 'operations'
    | 'finance'
    | 'sales'
    | 'hr'
    | 'supply_chain'
    | 'system';
  sequence: number;                // Urutan penampilan dalam App Launcher
  isCore: boolean;                 // true jika modul bawaan yang tidak bisa dicopot
  dependencies: string[];          // ID modul prasyarat
  optionalDependencies?: string[]; // ID modul yang dipakai bila terpasang, tanpa menjadi prasyarat (integrasi dijaga "apakah modul terpasang")
  permissions: PermissionDefinition[]; // Daftar izin yang disediakan oleh modul
  navigation: NavigationItem[];    // Struktur tautan navigasi
  settingsPath?: string;           // Rute konfigurasi modul
  icon?: string;                   // Ikon Material Design (contoh: "mdi-cash-register")
  color?: string;                  // Warna aksen modul (Hex)
}
```

## 3. Kontrak Navigasi Dinamis

```typescript
export interface NavigationItem {
  id: string;                      // Unik per modul
  label: string;                   // Teks menu
  icon: string;                    // Ikon MDI
  path: string;                    // Rute internal Vue Router
  order: number;                   // Urutan penampilan
  parentId?: string;               // ID navigasi induk untuk sub-menu
  permissions?: string[];          // Wajib memiliki salah satu izin ini
  badge?: {
    text: string;
    color?: string;
  };
}
```

## 4. Aturan Kepatuhan Modul
1. **Tidak Ada Akses Database Langsung Lintas Modul**: Modul A tidak boleh menulis query langsung ke tabel yang dimiliki Modul B. Modul A wajib memanggil Service Modul B atau Core API.
2. **Deklarasi Izin Lengkap**: Setiap aksi create/read/update/delete wajib terpetakan ke kode permission di manifest.
3. **Kompatibilitas Versi**: Pembaruan modul harus mematuhi kaidah Semantic Versioning (SemVer).
