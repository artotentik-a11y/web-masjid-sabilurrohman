# Website Masjid Sabilurrohman — Login Dashboard v0.3

## Fitur yang ditambahkan
- Halaman masuk administrator di `/admin/login` menggunakan Supabase Auth (email + password).
- Validasi sesi, profil, status aktif, dan role dari `public.profiles` sebelum dashboard ditampilkan.
- Tombol keluar (sign out).
- Lupa kata sandi melalui email pemulihan Supabase dan halaman `/admin/reset-password`.
- Ringkasan jumlah artikel, agenda, galeri, dan profil pengelola (sesuai kebijakan RLS).

## Konfigurasi lokal
1. Salin `.env.example` menjadi `.env`.
2. Isi `PUBLIC_SUPABASE_URL` dan `PUBLIC_SUPABASE_ANON_KEY` dengan Project URL dan publishable/anon key dari Supabase.
3. Jangan pernah memasukkan `service_role` / secret key ke variabel `PUBLIC_` atau ke browser.
4. Jalankan `npm install`, lalu `npm run dev`.
5. Buka `/admin/login`.

## Konfigurasi Netlify
Tambahkan dua environment variable berikut pada Site configuration → Environment variables, lalu lakukan redeploy:
- `PUBLIC_SUPABASE_URL`
- `PUBLIC_SUPABASE_ANON_KEY` (atau publishable key Supabase)

## Konfigurasi URL Supabase Auth
Di Authentication → URL Configuration:
- Site URL: domain website produksi (misalnya domain Netlify yang sudah aktif).
- Redirect URLs: tambahkan URL produksi diikuti `/admin/reset-password`, serta URL development lokal `http://localhost:4321/admin/reset-password`.

Pastikan email provider aktif dan SMTP/email delivery telah dikonfigurasi sesuai kebutuhan.

## Catatan keamanan penting
- Jangan aktifkan pendaftaran publik untuk dashboard. Buat akun pengelola dari Supabase Dashboard atau alur undangan yang dikendalikan Super Admin.
- Halaman Astro ini merupakan website statis: pemeriksaan sesi di browser mengatur tampilan dashboard, sedangkan pembatasan akses data wajib ditegakkan oleh Row Level Security (RLS) Supabase. Jangan menganggap menyembunyikan halaman sebagai pengamanan data.
- Uji seluruh policy RLS dengan akun dari setiap role sebelum memasukkan data keuangan atau data pribadi.
- Jangan pernah mengekspos `service_role` key.

## Struktur yang sudah tersedia
Website publik Astro, halaman dashboard, skema awal Supabase (`supabase/schema.sql`), aset logo/foto, dan konfigurasi Netlify.
