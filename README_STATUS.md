# Status Project Fursa Prima

Dokumen ini dibuat sebagai catatan handoff singkat jika chat agent di IDE ter-reset setelah reopen workspace.

## Lokasi Project

- Folder aktif project: `/root/FursaPrima`
- Folder lama `/root/asdef-personal` sudah tidak dipakai

## Status Runtime

- PM2 menjalankan 2 proses:
  - `prima-assistant-bot`
  - `prima-assistant-crm`
- Dashboard CRM berjalan di port `3010`
- Auto-backup periodik sudah dipasang lewat `git-backup.timer`

## Fitur Prima Assistant yang Sudah Jalan

- Persona bot: **Prima Assistant**, asisten resmi **Fursa Prima**
- Bahasa Indonesia, singkat, padat, profesional
- Bisa edukasi dasar forex:
  - pips
  - leverage
  - trend
  - support/resistance
  - candlestick
- Bisa web search untuk:
  - berita forex terkini
  - analisa fundamental
  - kalender ekonomi
  - sentimen market
- Hasil search dirapikan ke Bahasa Indonesia dan menampilkan sumber
- Bisa analisa screenshot chart secara edukatif
- Bisa membaca konteks reply/quoted message dengan lebih baik
- Ada sapaan awal dan sapaan waktu otomatis
- Bisa baca display name WhatsApp user
- Bisa minta dan simpan nama panggilan user
- Ada command:
  - `RESET NAMA`
  - `GANTI NAMA <nama>`

## Memory dan Data Lokal

- Riwayat chat: `chat_memory.json`
- Profil user: `user_profiles.json`
- Data CRM: `crm_contacts.json`
- File runtime/sensitif sudah di-ignore dari Git:
  - `.env`
  - `.wwebjs`
  - file memory/CRM JSON

## CRM yang Sudah Ada

- Kontak WhatsApp masuk otomatis tercatat
- Field CRM dasar sudah ada, termasuk:
  - nama
  - nomor
  - first/last contact
  - stage
  - priority
  - interests
  - last intent
  - last topic
  - needs summary
  - tags
  - needs admin
- Dashboard CRM sudah bisa menampilkan daftar dan detail kontak

## File Penting

- Bot utama: `index.js`
- Dashboard CRM: `crm-dashboard.js`
- PM2 config: `ecosystem.config.js`
- Git ignore: `.gitignore`
- Backup script: `scripts/git-backup.sh`
- Timer backup:
  - `scripts/git-backup.service`
  - `scripts/git-backup.timer`

## Command Penting

### PM2

```bash
cd /root/FursaPrima
pm2 status
pm2 logs prima-assistant-bot --lines 100
pm2 logs prima-assistant-crm --lines 100
pm2 restart ecosystem.config.js
pm2 save
```

### CRM Dashboard

```bash
curl http://localhost:3010/api/health
curl http://localhost:3010/api/meta
```

### Git Backup

```bash
cd /root/FursaPrima
npm run git:backup
systemctl status git-backup.timer
journalctl -u git-backup.service -n 50 --no-pager
```

## Catatan Penting

- Jika IDE masih membuka path lama, file akan terlihat `not found`
- Solusinya: reopen folder `/root/FursaPrima`
- Chat agent di panel IDE bisa reset saat workspace dibuka ulang, tetapi file project tetap aman

## Next Step yang Masuk Akal

- Sambungkan repo GitHub jika belum selesai
- Uji auto-backup sampai benar-benar push ke GitHub
- Kembangkan CRM dashboard agar bisa edit stage, priority, notes, dan follow-up
- Tambah funnel prospek untuk kebutuhan edukasi forex
