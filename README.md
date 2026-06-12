# FursaPrima (WhatsApp-Bot-CRM)

Aplikasi WhatsApp Bot + CRM sederhana untuk otomatisasi chat, manajemen kontak, dan operasional harian melalui WhatsApp Web.

## Prasyarat

Pastikan environment sudah terpasang:

- **Node.js** v18+ (disarankan)
- **npm**
- **Google Chrome/Chromium** (dibutuhkan oleh `whatsapp-web.js`)
- (Opsional) **PM2** untuk menjalankan bot di background

Cek versi:

```bash
node -v
npm -v
```

## Instalasi

### 1) Clone repository

```bash
git clone https://github.com/defqi/WhatsApp-Bot-CRM.git
cd WhatsApp-Bot-CRM
```

### 2) Install dependencies

```bash
npm install
```

### 3) Konfigurasi environment

Buat file `.env` di root project, lalu isi variabel yang dibutuhkan aplikasi.

Contoh minimal:

```env
NODE_ENV=development
```

> Catatan: project ini menggunakan layanan eksternal (mis. model AI/API), jadi pastikan semua API key yang dibutuhkan sudah diisi di `.env` sesuai implementasi kamu.

## Menjalankan Aplikasi

### Jalankan bot utama

```bash
npm start
```

Script ini menjalankan:

```bash
node index.js
```

### Jalankan CRM dashboard

```bash
npm run crm
```

Script ini menjalankan:

```bash
node crm-dashboard.js
```

## Menjalankan dengan PM2 (Opsional, untuk server)

Project ini sudah menyediakan script PM2 di `package.json`:

```bash
npm run pm2:start
npm run pm2:logs
npm run pm2:restart
npm run pm2:stop
npm run pm2:delete
```

## Login WhatsApp

Saat pertama kali dijalankan, QR akan muncul (terminal/file) dan perlu discan dari WhatsApp:

- WhatsApp (HP) → **Perangkat Tertaut** → **Tautkan Perangkat**

Setelah berhasil, session biasanya tersimpan di folder lokal (`.wwebjs*`).

## Script yang Tersedia

Berdasarkan `package.json`:

- `npm start` → `node index.js`
- `npm run crm` → `node crm-dashboard.js`
- `npm run pm2:start` → `pm2 start ecosystem.config.js`
- `npm run pm2:restart` → `pm2 restart ecosystem.config.js`
- `npm run pm2:stop` → `pm2 stop ecosystem.config.js`
- `npm run pm2:delete` → `pm2 delete ecosystem.config.js`
- `npm run pm2:logs` → `pm2 logs --lines 200`
- `npm run git:backup` → `bash scripts/git-backup.sh`

## Troubleshooting Singkat

### QR tidak muncul / gagal autentikasi
- Pastikan koneksi internet stabil
- Tutup proses lama lalu jalankan ulang bot
- Coba hapus session lama jika corrupt (`.wwebjs`, `.wwebjs_cache`) lalu login ulang

### Dependency error

```bash
rm -rf node_modules package-lock.json
npm install
```

### Port/Process bentrok
- Cek proses Node/PM2 aktif
- Restart service via PM2 atau kill proses lama

## Keamanan

- **Jangan commit file `.env`**
- Jangan simpan token/API key di source code
- Pastikan `.gitignore` mencakup secret dan file session sensitif

## Lisensi

Saat ini lisensi pada project: **ISC**.
