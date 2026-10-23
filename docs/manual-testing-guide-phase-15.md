# Panduan Pengujian Manual — Phase 15 (Lisensi Community & Enterprise)

Lisensi bersifat offline dan berlaku untuk seluruh instalasi (deployment). Panduan ini memakai **kunci pengembangan** yang Anda buat
sendiri; kunci produksi belum ada (lihat `docs/licensing-operations.md` §1).

Login: `admin@nusa.erp / Admin123!` (system-admin), `staff@nusa.erp / Staff123!` (employee).

## 0. Persiapan (sekali saja)

1. Hentikan `pnpm dev:api` jika sedang berjalan.
2. Di root proyek:
   ```bash
   pnpm build:manifest
   pnpm db:push        # menambah 2 tabel kosong: core_deployment, core_license_activations
   pnpm db:generate
   ```
3. Buat kunci pengembangan **di luar folder proyek** (CLI menolak menulis di dalam repositori):
   ```bash
   pnpm license keygen --key-id dev-manual --out C:/nusa-license-dev-keys
   ```
   Hasil: `dev-manual.private.pem` (kunci privat) dan `dev-manual.pub.pem` (kunci publik).
4. Tambahkan ke `apps/api/.env`:
   ```
   LICENSE_DEV_KEYS_DIR="C:/nusa-license-dev-keys"
   ```
5. Jalankan `pnpm dev:api` dan `pnpm dev:web`. Di log API harus muncul:
   `Kunci lisensi PENGEMBANGAN dipercaya: dev-manual` dan `Deployment NUSA-…: edisi COMMUNITY, status lisensi COMMUNITY.`

## 1. Community tanpa lisensi

1. Login sebagai admin. Buka menu pengguna (kanan atas) → **Lisensi** (atau Beranda → navigasi Workspace → Lisensi).
2. Pastikan: judul **Community Edition**, status **Community**, teks "Belum ada lisensi Enterprise yang terpasang", Deployment ID
   berformat `NUSA-XXXXXX-XXXXXX-XXXXXX-XXXXXX` dengan tombol salin.
3. **Hak Enterprise**: Modul Advanced Analytics dan Fitur Proyeksi Pendapatan berstatus "Tidak termasuk".
4. **Batas Penggunaan**: jumlah pengguna/perusahaan aktif, Batas "Tanpa batas", keterangan Community tidak membatasi.
5. Buka **Apps Catalog**: Advanced Analytics bergembok, tombol Install nonaktif, ada catatan "Memerlukan hak modul "analytics"".
   Modul Community lain tetap bisa dipasang/dipakai seperti biasa.
6. Restart API: Deployment ID tidak berubah.

## 2. Aktivasi offline

1. Di halaman Lisensi klik **Aktifkan Lisensi Enterprise**. Tab **Aktivasi Lisensi** terbuka.
2. Klik **Salin permintaan**, simpan sebagai `C:/nusa-license-dev-keys/request.txt`.
3. Terbitkan lisensi (sebagai "penerbit"):
   ```bash
   pnpm license issue --key C:/nusa-license-dev-keys/dev-manual.private.pem --key-id dev-manual \
     --request C:/nusa-license-dev-keys/request.txt --license-id NUSA-DEV-0001 --expires 2027-12-31 \
     --modules analytics --max-users 20 --out C:/nusa-license-dev-keys/NUSA-DEV-0001.lic
   ```
4. Di halaman aktivasi pilih berkas `NUSA-DEV-0001.lic` (atau tempel isinya) → **Periksa Lisensi**.
   Harus tampil "Tanda tangan digital valid…", "Aktivasi lisensi baru", serta organisasi, ID, masa berlaku, modul `analytics`,
   fitur `—`, batas 20 pengguna aktif.
5. Klik **Aktifkan Lisensi** → pesan sukses, edisi Enterprise. **Lihat Status Lisensi**: status **Aktif**, tanggal berakhir,
   sisa hari, masa tenggang 14 hari, diaktifkan oleh admin. Riwayat berisi "Aktivasi".

## 3. Hak modul dan fitur

1. Apps Catalog → **Advanced Analytics** → Install (sekarang bisa).
2. Buka **Executive Dashboard**: ringkasan dan tabel pendapatan per bulan dari pesanan penjualan terkonfirmasi (angka nyata, boleh nol).
3. Buka **Revenue Forecast**: muncul halaman **"Fitur Proyeksi Pendapatan memerlukan lisensi Enterprise"** dengan kode
   `analytics.forecasts`, halaman asal, tombol Pengaturan Lisensi / Coba Lagi. (Lisensi hanya memberi modul, bukan fitur ini.)
4. Login sebagai staff (jendela privat): tidak ada menu Lisensi; membuka `/admin/license` kembali ke Beranda.

## 4. Perpanjangan dan penolakan

1. Terbitkan perpanjangan yang menambah fitur:
   ```bash
   pnpm license renew --from C:/nusa-license-dev-keys/NUSA-DEV-0001.lic --key C:/nusa-license-dev-keys/dev-manual.private.pem \
     --key-id dev-manual --expires 2028-06-30 --features analytics.forecasts --out C:/nusa-license-dev-keys/NUSA-DEV-0001-r.lic
   ```
2. Aktivasi → pilih `NUSA-DEV-0001-r.lic` → Periksa: "Perpanjangan lisensi terpasang" → **Perpanjang Lisensi**.
   Revenue Forecast kini terbuka (atau tampil info bila data penjualan terkonfirmasi kurang dari 3 bulan).
3. Penolakan (status lisensi tidak boleh berubah setelah tiap percobaan):
   - Tempel lagi `NUSA-DEV-0001.lic` (yang lama) → Periksa: "tidak lebih baru dari lisensi terpasang".
   - Ubah satu huruf di tengah isi lisensi → Periksa: "Tanda tangan digital lisensi tidak valid".
   - Tempel teks JSON sembarang → "Format lisensi tidak dikenali".
   - Terbitkan dengan `--deployment NUSA-AAAAAA-AAAAAA-AAAAAA-AAAAAA --org "Lain" --license-id NUSA-DEV-0099` (tanpa `--request`)
     lalu periksa → "diterbitkan untuk deployment …",
     detail lisensi tetap ditampilkan tetapi tombol aktivasi tidak ada.
4. Riwayat Lisensi: ada Aktivasi, Perpanjangan, Ditolak; filter per jenis dan paginasi berfungsi.

## 5. Batas pengguna dan perusahaan

1. Catat "Pengguna aktif" di Batas Penggunaan (misal 15). Terbitkan lisensi pengganti dengan batas tepat sebesar itu:
   ```bash
   pnpm license issue --key C:/nusa-license-dev-keys/dev-manual.private.pem --key-id dev-manual --request C:/nusa-license-dev-keys/request.txt \
     --license-id NUSA-DEV-0002 --expires 2028-12-31 --modules analytics --features analytics.forecasts --max-users 15 --max-companies 2 \
     --out C:/nusa-license-dev-keys/NUSA-DEV-0002.lic
   ```
   Aktivasi: muncul konfirmasi **"Ganti lisensi terpasang?"** → Ganti Lisensi.
2. Manajemen Pengguna → buat pengguna baru → ditolak: "Batas lisensi tercapai: pengguna aktif 15 dari 15…".
3. Nonaktifkan satu pengguna → buat pengguna baru → berhasil. Mengaktifkan kembali pengguna yang tadi dinonaktifkan → ditolak.
4. Manajemen Entitas → tambah perusahaan → ditolak (batas 2). Data pengguna/perusahaan yang ada tidak berubah.

## 6. Masa tenggang dan kedaluwarsa

Waktu `--expires` memakai UTC (WIB − 7 jam). Contoh: pukul 14.00 WIB = `07:00:00Z`.

1. Masa tenggang: terbitkan `NUSA-DEV-0003` dengan `--expires <2 menit dari sekarang, UTC> --grace-days 1 --modules analytics`,
   aktifkan. Status **Segera berakhir**; tunggu 2 menit lalu muat ulang → **Masa tenggang**, peringatan kuning, Executive Dashboard
   masih terbuka. Beranda menampilkan pemberitahuan singkat untuk admin.
2. Kedaluwarsa: terbitkan `NUSA-DEV-0004` dengan `--expires <2 menit lagi> --grace-days 0`, aktifkan, tunggu 2 menit:
   - Lisensi: **Community Edition**, status **Berakhir**, data lisensi lama tetap tampil.
   - Executive Dashboard → halaman "Modul Advanced Analytics memerlukan lisensi Enterprise".
   - Apps Catalog: Analytics tetap "Terpasang" tetapi bergembok, dengan catatan data tetap tersimpan.
   - Modul Community (Kontak, Penjualan, dst.) berjalan normal; batas pengguna tidak berlaku lagi.
3. Pulihkan: aktifkan lisensi baru yang panjang (mis. `NUSA-DEV-0005`, `--expires 2028-12-31`); Analytics kembali dapat dibuka
   dengan data yang sama.

## 7. Restart dan kunci

1. Restart API: lisensi, status, dan Deployment ID tetap sama.
2. Kosongkan `LICENSE_DEV_KEYS_DIR` di `.env`, restart: status **Tidak valid** ("kunci … tidak dipercaya"), berjalan sebagai Community.
   Kembalikan nilainya dan restart untuk memulihkan.

## 8. Pengujian otomatis

```bash
cd apps/api
npx nest build
node --test test/licensing.unit.mjs
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test" node --test test/licensing.e2e.mjs
```
Suite e2e menjalankan API sendiri (port 4110) pada database uji, membuat kunci sementara, dan memblokir semua koneksi keluar.
Jangan jalankan terhadap database `nusa_erp`.

## Daftar periksa

- [ ] Community berjalan tanpa lisensi; Deployment ID stabil setelah restart
- [ ] Aktivasi offline: permintaan → issue → periksa → aktifkan
- [ ] Modul Analytics hanya dapat dipasang/dibuka dengan hak modul; Forecast butuh hak fitur
- [ ] Perpanjangan berhasil; lisensi lama, diubah, JSON sembarang, dan deployment lain ditolak tanpa mengubah status
- [ ] Batas pengguna/perusahaan menolak penambahan tanpa menghapus data
- [ ] Masa tenggang tetap memberi akses; setelah berakhir kembali ke Community, data dan instalasi modul tetap ada
- [ ] Riwayat mencatat aktivasi, perpanjangan, penggantian, dan penolakan
- [ ] Staff tidak dapat melihat atau mengubah lisensi
