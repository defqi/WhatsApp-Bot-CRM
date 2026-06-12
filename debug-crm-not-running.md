# Debug Session: crm-not-running
- **Status**: [OPEN]
- **Issue**: CRM dilaporkan tidak jalan setelah restart PM2, padahal sebelumnya sempat online.
- **Debug Server**: pending
- **Log File**: .dbg/trae-debug-log-crm-not-running.ndjson

## Reproduction Steps
1. Cek status PM2 untuk `prima-assistant-crm`.
2. Cek log runtime proses CRM.
3. Verifikasi port dan endpoint dashboard CRM.

## Hypotheses & Verification
| ID | Hypothesis | Likelihood | Effort | Evidence |
|----|------------|------------|--------|----------|
| A | Port CRM dipakai proses lain sehingga bind gagal | Medium | Low | Pending |
| B | `crm-dashboard.js` crash saat startup karena error runtime/syntax | High | Low | Pending |
| C | PM2 memakai cwd atau script path yang tidak sesuai setelah folder dipindah | Medium | Low | Pending |
| D | CRM sebenarnya online, tapi URL/port yang diakses tidak sesuai | Medium | Low | Pending |
| E | File data CRM bermasalah saat dibaca waktu startup | Low | Medium | Pending |

## Log Evidence
- `pm2 status prima-assistant-crm prima-assistant-bot` menunjukkan `prima-assistant-crm` status `online`.
- `pm2 logs prima-assistant-crm --lines 80 --nostream` menunjukkan log startup: `CRM Dashboard aktif di http://localhost:3010` tanpa error log.
- `curl -I -s http://127.0.0.1:3010/` mengembalikan `HTTP/1.1 200 OK`.
- `curl -s http://127.0.0.1:3010/api/health` mengembalikan `{"ok":true,"service":"crm-dashboard",...}`.
- `ss -ltnp | rg ':3010\\b'` menunjukkan port `3010` dalam status `LISTEN`.
- `hostname -I` menunjukkan host server pada `192.168.5.220`.
- `ecosystem.config.js` mengarah ke `crm-dashboard.js` dengan `CRM_PORT=3010`.

## Verification Conclusion
- A: Rejected sementara. Tidak ada indikasi bind port gagal karena endpoint port 3010 merespons 200.
- B: Rejected sementara. Tidak ada error runtime/syntax pada log startup CRM.
- C: Rejected sementara. PM2 menggunakan `crm-dashboard.js` dengan `cwd=__dirname` yang sesuai.
- D: Confirmed. CRM online di environment server, tetapi browser user membuka `localhost:3010` pada network namespace lain sehingga muncul `ERR_CONNECTION_REFUSED`.
- E: Rejected sementara. Tidak terlihat kegagalan baca file saat startup.
