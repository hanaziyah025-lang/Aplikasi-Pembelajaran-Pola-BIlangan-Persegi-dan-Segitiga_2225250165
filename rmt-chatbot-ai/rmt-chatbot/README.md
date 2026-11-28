# Asisten Belajar RMT (Chatbot AI)

Chatbot pembimbing matematika berbasis **Rigorous Mathematical Thinking (RMT)** dengan
pengelolaan **Cognitive Load** (Intrinsic, Extraneous, Germane). AI **tidak memberi jawaban akhir**,
tetapi membimbing siswa selangkah demi selangkah.

## 1. Cara menjalankan
1. Install Node.js 18+ → https://nodejs.org
2. Buka folder ini di VS Code → buka Terminal (Ctrl + `)
3. Jalankan:
   ```bash
   npm install
   cp .env.example .env      # Windows (CMD): copy .env.example .env
   ```
4. Buka file `.env`, isi `AI_API_KEY` dengan API key kamu.
5. Jalankan:
   ```bash
   npm start
   ```
6. Buka http://localhost:3000

## 2. Cara mendapatkan API key
**DeepSeek (sesuai tugas):** daftar di https://platform.deepseek.com → menu *API Keys* → *Create new API key*.
Catatan: DeepSeek umumnya memakai saldo prabayar (murah, tetapi tidak selalu gratis).
Kalau butuh yang benar-benar gratis, ganti 3 baris di `.env` ke **Groq / OpenRouter (model :free) / Google Gemini**
(contoh sudah ada di `.env.example`). Tidak perlu mengubah kode. Nama model bisa berubah,
cek dokumentasi penyedia untuk nama terbaru.

## 3. Keamanan (WAJIB, sesuai arahan dosen)
- API key hanya ada di `.env` (backend). **Jangan** ditaruh di `app.js`/frontend.
- `.env` sudah masuk `.gitignore` → tidak ikut ter-commit ke GitHub.
- Sebelum `git push`, cek `git status`: file `.env` tidak boleh muncul.
- Jika key sempat ter-upload, **hapus/regenerate key** di dashboard penyedia.

## 4. Struktur file
```
server.js          backend Express (proxy ke AI, key aman di sini)
rmtPrompt.js       prompt RMT + Cognitive Load (inti pedagogis, edit di sini)
public/index.html  tampilan chat
public/style.css
public/app.js      logika chat, indikator 6 langkah RMT, level petunjuk
.env.example       contoh konfigurasi
```

## 5. Menggabungkan ke aplikasi kamu yang sudah ada
- **Aplikasi Node/Express:** salin `rmtPrompt.js`, copy route `POST /api/chat` dari `server.js` ke server-mu,
  lalu salin `public/app.js`, `style.css` dan isi `<main>` di `index.html` ke halaman-mu.
- **Aplikasi React/Vue/dll.:** jalankan folder ini sebagai backend, lalu dari frontend panggil
  `fetch('http://localhost:3000/api/chat', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({messages, problem, hintLevel})})`
  (tambahkan `app.use(require('cors')())` + `npm i cors` jika beda port).
- Respons: `{ reply: "teks", meta: { fase, langkah, beban, petunjuk } }`.

## 6. Fitur yang menjawab ketentuan tugas
| Ketentuan dosen | Implementasi |
|---|---|
| Membimbing bertahap | Prompt: satu langkah kecil + satu pertanyaan per balasan |
| Kelola Cognitive Load | Aturan intrinsic/extraneous/germane di `rmtPrompt.js`; label beban tampil di UI |
| Petunjuk sesuai kesulitan, bukan jawaban | Tombol "Beri petunjuk lebih" (level 0–4), jawaban akhir dilarang |
| Tahapan RMT | 3 fase / 6 langkah, ditampilkan sebagai indikator |
| Dasar penelitian | Tombol "Unduh riwayat (JSON)" berisi log fase, beban, level petunjuk |

> Sesuaikan isi `rmtPrompt.js` dengan hasil wawancara Cognitive Load dan uji soal siswa kamu
> (mis. tambahkan kesulitan spesifik yang ditemukan) supaya aplikasi sesuai kebutuhan siswa.
