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
