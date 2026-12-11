# Project Plan: X Korea Evergreen Autopost

## 1. Tujuan & Konsep Utama

- **Platform:** X API v2 (`POST /2/tweets`).
- **Frekuensi:** 3 post per hari (pagi, siang, malam).
- **Karakteristik konten:** Evergreen, bukan berita harian/gosip, tetapi tetap relevan dengan konteks hari (`Senin`–`Minggu`), periode bulan, dan jam terbit WIB.
- **Aturan teks wajib:** Tanpa URL, tanpa karakter Hangul/Hanja (istilah Korea ditulis dengan romanisasi Latin), dan maksimal 1 hashtag. Batas post 110–235 karakter.
- **Biaya target:**
  - Infrastruktur: Rp0 dengan menjalankan aplikasi langsung di komputer/server yang tersedia, tanpa container.
  - DeepSeek: perkiraan ~¥0,08–¥0,13 CNY/bulan, bergantung pada penggunaan token dan cache.
  - X API: perkiraan $1,35 USD/bulan untuk 90 post teks × $0,015/post; harga dapat berubah.

## 2. Arsitektur Sistem

```text
[Node.js Process + node-cron (Asia/Jakarta)]
        │
        ▼
[Context & History Loader] ──► Baca 20 topik terakhir dari SQLite
        │
        ▼
[DeepSeek API Client]      ──► System prompt statis + user prompt dinamis
        │
        ▼
[Guardrail Validator]      ──► Cek panjang, anti-URL, anti-Hangul/Hanja,
        │                      anti-kata basi, maks. 1 hashtag
        │                      (retry maksimal 3 kali jika gagal)
        ▼
[SQLite Pending State]     ──► Simpan post sebelum jitter untuk recovery
        │
        ▼
[Random Jitter Delay]      ──► Tunggu acak 0–15 menit
        │
        ▼
[X API Publisher]          ──► POST /2/tweets (OAuth 2.0 User Context)
        │
        ▼
[SQLite State Logger]      ──► Simpan post_text, topic_summary, tweet_id, status
        │
        ▼
[Local Dashboard]          ──► Status, riwayat post, dan log
```

## 3. Pilar Konten & Penjadwalan (WIB)

| Slot | Waktu Generate | Jitter | Estimasi Jam Tayang | Pilar Konten |
| --- | --- | --- | --- | --- |
| **Pagi** | `07:45 WIB` | 0–15 menit | `07:45–08:00 WIB` | *Daily Relatable Mood*: rutinitas pagi, kerja/kuliah, dan dinamika keseharian Korea. |
| **Siang** | `12:45 WIB` | 0–15 menit | `12:45–13:00 WIB` | *Culture & Pop Nuance*: idiom, etika sosial, kebiasaan makan/nongkrong, detail K-drama/variety. |
| **Malam** | `20:15 WIB` | 0–15 menit | `20:15–20:30 WIB` | *Winding Down & Discussion*: refleksi ringan, *comfort watch/playlist*, atau pertanyaan santai. |

Istilah Korea harus ditulis dalam romanisasi Latin (contoh: *noona*, *aegyo*, *jjigae*), bukan Hangul/Hanja. Aturan ini berlaku untuk prompt dan diperiksa kembali oleh validator.

## 4. Struktur Project

```text
x-korea-autopost/
├── src/
│   ├── index.js        # Entry point, cron scheduler, retry, jitter, dan CLI
│   ├── prompts.js      # System prompt statis dan builder konteks
│   ├── deepseek.js     # DeepSeek API, non-thinking, JSON output
│   ├── validator.js    # Pemeriksaan panjang teks, URL, Hangul/Hanja, dan hashtag
│   ├── xClient.js      # OAuth 2.0 Bearer, POST /2/tweets, dan DRY_RUN
│   ├── oauthSetup.js   # Authorization Code + PKCE, refresh token
│   ├── dashboard.js    # UI lokal, API status/post/log, tanpa dependency tambahan
│   └── db.js           # SQLite, riwayat topik, status eksekusi, dan log
│   ├── dashboard.js    # UI lokal, API status/post/log, tanpa dependency tambahan
├── test/               # Unit test
├── data/               # Database SQLite (lokal, tidak masuk Git)
├── .env.example        # Template konfigurasi
├── package.json        # Skrip dan dependency Node.js
└── PLAN.md             # Dokumen rencana ini
```

## 5. Tahapan Eksekusi

### Fase 1: Persiapan Akun dan Kredensial

- [ ] Buat API key di DeepSeek Platform dan siapkan saldo.
- [ ] Buat app di X Developer Portal, aktifkan OAuth 2.0 user authentication, set callback `http://127.0.0.1:8787/callback`, dan siapkan Client ID serta Client Secret jika app merupakan confidential client.
- [ ] Otorisasi user dengan scope `tweet.read`, `tweet.write`, `users.read`, dan `offline.access` melalui Authorization Code + PKCE. App-only Bearer Token tidak dapat digunakan untuk membuat post.
- [ ] Isi kredit pay-per-use X Developer Console.
- [ ] Simpan kredensial hanya di `.env`; jangan masukkan ke Git.

### Fase 2: Persiapan Runtime dan Storage

- [ ] Siapkan Node.js 22 atau lebih baru dan npm pada komputer/server yang akan menjalankan aplikasi.
- [ ] Pasang dependency dengan `npm install`.
- [ ] Siapkan database SQLite lokal dan tabel `posts` untuk slot, hari, ringkasan topik, teks, hash, tweet ID, status, dan waktu.
- [ ] Pastikan `.env` dan direktori database tidak terlacak Git.

### Fase 3: Core Pipeline

- [ ] Buat system prompt statis dan user prompt dinamis yang memuat hari, periode bulan, slot, serta 20 topik terbaru.
- [ ] Integrasikan DeepSeek dengan model `deepseek-flash`, mode thinking nonaktif, dan JSON output.
- [ ] Validasi post: 110–235 karakter, tanpa URL, tanpa Hangul/Hanja, maksimal 1 hashtag, dan bebas frasa berita/waktu sempit.
- [ ] Integrasikan publikasi X API v2 dengan OAuth 2.0 user-context Bearer token, refresh token, dan `DRY_RUN=true` sebagai nilai aman default.
- [ ] Simpan post berstatus `pending` sebelum jitter dan lakukan pemeriksaan hash untuk mencegah teks identik.

### Fase 4: Scheduler, Uji Coba, dan Operasional Lokal

- [ ] Jadwalkan slot WIB: `45 7 * * *`, `45 12 * * *`, dan `15 20 * * *`.
- [ ] Tambahkan retry maksimal 3 kali untuk hasil yang gagal validasi dan CLI `--now <slot>` untuk uji manual.
- [ ] Jalankan `npm test` dan uji ketiga slot dengan `DRY_RUN=true`; pastikan hasil dan status tersimpan di SQLite.
- [ ] Jalankan proses aplikasi langsung di host menggunakan `npm start`.
- [ ] Jalankan dashboard lokal `http://127.0.0.1:8788` dengan Basic Authentication untuk memantau status, riwayat post, dan log SQLite.
- [ ] Pada cPanel/Passenger, gunakan port dari `process.env.PORT`; jangan set port internal manual.
- [ ] Atur host agar proses tetap berjalan setelah logout/restart menggunakan mekanisme service bawaan OS, misalnya `launchd` pada macOS atau `systemd` pada Linux.

### Fase 5: Go-Live dan Pemantauan

- [ ] Pastikan uji DRY_RUN berhasil dan semua kredensial sudah benar.
- [ ] Ubah `DRY_RUN=false` pada `.env`, lalu jalankan aplikasi sebagai service host.
- [ ] Pantau log publikasi pertama dan saldo DeepSeek serta X Developer Console setelah 24 jam.
- [ ] Pastikan status `pending`, `published`, `dry_run`, dan `failed` di SQLite ditinjau jika proses host berhenti atau publikasi gagal.
- [ ] Konfigurasikan SMTP dan isi `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, serta `EMAIL_TO` untuk menerima email setelah publish berhasil.
