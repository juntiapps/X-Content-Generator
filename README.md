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

Setelah mengisi `DASHBOARD_USERNAME` dan `DASHBOARD_PASSWORD`, jalankan `npm start`, lalu buka `http://127.0.0.1:8788/dashboard`. Browser meminta username dan password melalui Basic Authentication. Dashboard menampilkan status proses, riwayat post, dan log; data diperbarui otomatis setiap 5 detik. Root `/` hanya menampilkan health-check publik minimal agar pemeriksaan ketersediaan Passenger dapat mengakses aplikasi tanpa autentikasi.

Riwayat post dan log ditampilkan 20 item per halaman dengan navigasi terpisah; halaman aktif dipertahankan saat dashboard diperbarui otomatis. Tampilan mobile menggunakan kartu, sedangkan layar lebar menampilkan tabel. API privat `/api/posts?page=1` dan `/api/logs?page=1` mengembalikan `{ items, page, pageSize, total, totalPages }`; parameter `page` harus berupa bilangan bulat positif dan halaman yang melebihi jumlah data dijepit ke halaman terakhir.

Dashboard memakai Bootstrap 5 melalui CDN untuk grid, card, tabel, badge, alert, dan komponen responsif. Pagination server-side tetap ditangani API serta JavaScript aplikasi. Node.js tidak memerlukan dependency Bootstrap tambahan.

Saat sebuah slot berjalan, aplikasi terlebih dahulu mencari post terbaru untuk slot yang sama dengan status `failed` atau `dry_run` dari seluruh riwayat. Jika ditemukan, teks post tersebut dicoba publikasikan kembali tanpa generate konten baru. Post `pending` tetap ditangani oleh recovery saat aplikasi mulai.

Setiap slot mengklaim satu kunci tanggal Jakarta + slot di SQLite sebelum generate. Ini mencegah beberapa worker menjalankan slot yang sama lebih dari sekali pada hari yang sama; pastikan semua worker production menggunakan `DATABASE_PATH` yang sama.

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

### Menyiapkan token di production

File token tidak ikut Git/deploy karena direktori `data/` diabaikan. Buat token di komputer yang sudah memiliki `.env.production`:

```bash
npm run auth:x-production
```

Perintah ini menggunakan kredensial X dari `.env.production` dan menyimpan token di `X_OAUTH2_TOKEN_PATH` (default `./data/x-oauth-tokens.json`). Pindahkan file tersebut ke server production melalui kanal aman seperti SSH/SFTP; jangan commit atau tempel isinya ke log. Pastikan proses production membaca path yang sama dan dapat menulis file itu agar refresh token tersimpan. Untuk server POSIX, batasi akses file dengan `chmod 600`.

Aktifkan `DRY_RUN=false` hanya setelah token tersedia di server. Saat `DRY_RUN=true`, aplikasi tidak membaca token; bila pesan token tetap muncul, periksa environment proses yang sedang berjalan lalu restart service setelah memperbaiki konfigurasinya.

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

## Notifikasi email

Aplikasi dapat mengirim email hanya ketika posting ke X gagal. Notifikasi mencakup slot, pesan error, dan teks post. Email tidak dikirim setelah posting berhasil atau saat dry-run.

Tambahkan konfigurasi SMTP ke `.env`:

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=alamat@gmail.com
SMTP_PASS=app-password
EMAIL_FROM=alamat@gmail.com
EMAIL_TO=penerima@example.com
```

Untuk Gmail, gunakan App Password jika akun mengaktifkan 2-Step Verification. Untuk provider lain, sesuaikan `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, dan kredensialnya. Jika `SMTP_HOST`, `EMAIL_FROM`, atau `EMAIL_TO` belum disetel, notifikasi dilewati tanpa mengganggu publish. Email tidak dikirim pada `DRY_RUN=true`; kegagalan SMTP hanya dicatat sebagai warning dan tidak mengubah status post menjadi gagal.