# X Korea Evergreen Autopost

Bot Node.js untuk menghasilkan dan menjadwalkkan 3 post evergreen per hari ke X API v2.

## Jalankan

```bash
cp .env.example .env
npm install
npm test
npm run dry-run
```

Default `DRY_RUN=true`. Jangan ubah ke `false` sampai kredensial DeepSeek dan X sudah disetel.

Setelah mengisi `DASHBOARD_USERNAME` dan `DASHBOARD_PASSWORD`, jalankan `npm start`, lalu buka `http://127.0.0.1:8788`. Browser meminta username dan password melalui Basic Authentication. Dashboard menampilkan status proses, riwayat post, dan log; data diperbarui otomatis setiap 5 detik.

Gunakan password yang kuat dan jangan commit `.env`.
Pada cPanel/Passenger, aplikasi otomatis menggunakan `process.env.PORT` dan bind untuk koneksi Passenger; `DASHBOARD_PORT` hanya menjadi fallback lokal. Tidak perlu mengatur atau membuka port publik secara manual.

## Hubungkan akun X (OAuth 2.0)

Di pengaturan app X, aktifkan OAuth 2.0 user authentication dan set callback URL persis ke `http://127.0.0.1:8787/callback`. Berikan scope `tweet.read`, `tweet.write`, `users.read`, dan `offline.access`.

Isi `X_OAUTH2_CLIENT_ID` dan, jika app merupakan confidential client, `X_OAUTH2_CLIENT_SECRET` di `.env`. Consumer Key/Secret dan app-only Bearer Token bukan kredensial user untuk membuat post.

Jalankan setup sekali untuk mengotorisasi akun dan menyimpan access/refresh token ke file lokal dengan permission terbatas:

```bash
npm run auth:x
```

Token akan diperbarui otomatis saat kedaluwarsa. Jangan bagikan atau commit `.env` maupun `data/x-oauth-tokens.json`.

Flag manual:

```bash
node src/index.js --now pagi --dry-run
node src/index.js --now siang --dry-run
node src/index.js --now malam --dry-run
```

Log terminal dan dashboard juga dapat dipantau dari terminal:

```bash
npm start
```