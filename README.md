# SakuCatat

Aplikasi pencatat keuangan pribadi (web + PWA). Backend Node.js tanpa dependensi tambahan.

## Menjalankan di laptop

```bash
node server.js          # butuh Node 18+
npm test                # tes otomatis (daftar, login, transaksi, admin)
```

Buka http://localhost:3000. Saat pertama kali jalan, password admin dibuat acak dan
ditampilkan **sekali** di terminal. Atur sendiri lewat environment variable.

## Environment variable

| Nama | Fungsi |
|---|---|
| `ADMIN_EMAIL` | email login portal admin (default `admin@sakucatat.id`) |
| `ADMIN_PASSWORD` | password admin (wajib diisi di hosting online) |
| `PORT` | port server (default 3000) |
| `DB_PATH` | lokasi file data, misal `/data/db.json` pada disk persisten |
| `TOKEN_SECRET` | (opsional) kunci tanda tangan sesi; kalau kosong dibuat otomatis |

## Agar teman bisa memakai

1. **Satu Wi-Fi**: jalankan `node server.js`, bagikan alamat `http://192.168.x.x:3000` dari terminal.
   Fitur "Instal ke layar utama" TIDAK muncul di alamat http biasa.
2. **Online (disarankan)**: deploy ke layanan yang memberi HTTPS (Render, Railway, Fly.io, VPS).
   - Start command: `node server.js`
   - Isi `ADMIN_PASSWORD`
   - Pasang **disk persisten** dan set `DB_PATH` ke sana. Tanpa disk persisten, data akun
     hilang setiap kali server restart/deploy ulang.
3. **Jadi APK**: setelah punya alamat HTTPS, buat APK dari PWA lewat https://www.pwabuilder.com

## Catatan keamanan

- PIN disimpan ter-hash (scrypt), sesi memakai token bertanda tangan HMAC.
- Login/daftar dibatasi percobaannya. Akun nonaktif langsung kehilangan sesi.
- Jangan commit `data/db.json` (berisi data pengguna).

## Deploy ke Vercel + Supabase (data awet, gratis)

1. Supabase: buat project (region Singapore), buka **SQL Editor**, jalankan isi `supabase_setup.sql`.
2. Supabase: **Project Settings -> API Keys**, salin **Project URL** dan **secret key** (`sb_secret_...`) atau `service_role`. Jangan pernah dimasukkan ke frontend atau GitHub.
3. Vercel: **Settings -> Environment Variables**, isi:

| Nama | Isi |
|---|---|
| `SUPABASE_URL` | Project URL Supabase |
| `SUPABASE_SERVICE_KEY` | secret / service_role key |
| `ADMIN_PASSWORD` | password admin pilihan Anda |
| `ADMIN_EMAIL` | (opsional) email admin |
| `TOKEN_SECRET` | (disarankan) teks acak panjang |

4. Push ke GitHub, lalu **Redeploy**. Cek `https://<domain>.vercel.app/api/health`.

Mode penyimpanan dipilih otomatis: jika `SUPABASE_URL` dan `SUPABASE_SERVICE_KEY` terisi, data disimpan di Supabase;
jika tidak, memakai `data/db.json` seperti biasa.
