# Nusa ERP — UI/UX Design System & Business OS

## 1. Filosofi Tampilan: Business Operating System
Nusa ERP didesain menyerupai **Sistem Operasi Bisnis Profesional**. Aplikasi bisnis harian membutuhkan area layar horizontal yang maksimal untuk tabel data, laporan pembukuan, dan formulir transaksi berkolom banyak.

Oleh karena itu, Nusa ERP **tidak menggunakan sidebar vertikal permanen tradisional**.

## 2. Empat Pilar UI/UX Utama

### 1. Contextual Topbar Navigation
- Selalu berada di sisi atas dengan ketinggian ramping (52px).
- Memuat pemicu App Launcher di sisi kiri.
- Menampilkan konteks aktif: **Penyewa (Tenant)** dan **Entitas Cabang (Company)** dengan tombol alih cepat.
- Menampilkan bilah pencarian global cepat.
- Menampilkan indikator kesehatan API/DB dan avatar pengguna.

### 2. Business Desktop Workspace Tabs
- Mengadopsi pengalaman desktop OS (seperti tab browser bisnis).
- Setiap halaman modul atau transaksi yang dibuka menjadi sebuah tab.
- Pengguna dapat berpindah antar dokumen tanpa kehilangan state atau reload halaman.
- Tab dapat ditutup secara individual atau disematkan (*pinned*).

### 3. Dynamic App Launcher
- Dibuka dengan mengeklik tombol matriks aplikasi di topbar.
- Menampilkan seluruh suite bisnis dalam bentuk kartu grid yang dikelompokkan berdasarkan kategori.
- Dilengkapi dengan fitur pencarian cepat (*instant filter*).
- Menghadirkan identitas visual yang kaya (ikon tematik dan palet warna HSL/Hex khas modul).

### 4. Command Palette (`Ctrl + K` / `⌘K`)
- Bilah komando instan dengan navigasi berbasis keyboard penuh.
- Memungkinkan pencarian cepat rute modul, beralih entitas cabang, dan mengecek kesehatan sistem tanpa menggunakan tetikus (*mouse*).

## 3. Palet Warna & Tipografi
- **Background**: `#0B0F19` (Deep Slate Navy)
- **Surface**: `#111827` (Charcoal Slate)
- **Primary Accent**: `#0D9488` (Emerald Teal)
- **Secondary Accent**: `#38BDF8` (Sky Blue)
- **Warning/Accent**: `#F59E0B` (Warm Amber)
- **Typography**: Inter (Google Fonts) untuk keterbacaan teks bisnis optimal dan JetBrains Mono untuk kode/ID transaksi.
