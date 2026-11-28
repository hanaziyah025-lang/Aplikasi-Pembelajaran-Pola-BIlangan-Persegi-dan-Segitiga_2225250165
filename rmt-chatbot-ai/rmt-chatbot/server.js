require('dotenv').config();
const express = require('express');
const path = require('path');
const { buildSystemPrompt } = require('./rmtPrompt');

const app = express();
app.use(express.json({ limit: '50kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---- Konfigurasi (dibaca dari .env, JANGAN ditaruh di frontend) ----
const API_KEY = process.env.AI_API_KEY || process.env.DEEPSEEK_API_KEY;
const BASE_URL = (process.env.AI_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
const MODEL = process.env.AI_MODEL || 'deepseek-chat';
const PORT = process.env.PORT || 3000;

// ---- Pembatas request sederhana (anti spam) : 20 request / menit / IP ----
const hits = new Map();
function rateLimit(req, res, next) {
  const now = Date.now();
  const arr = (hits.get(req.ip) || []).filter((t) => now - t < 60000);
  if (arr.length >= 20) {
    return res.status(429).json({ error: 'Terlalu banyak permintaan. Tunggu sebentar ya.' });
  }
  arr.push(now);
  hits.set(req.ip, arr);
  next();
}

function parseMeta(text) {
  const m = text.match(/\[\[META:([^\]]*)\]\]/i);
  const meta = {};
  if (m) {
    m[1].split(';').forEach((pair) => {
      const [k, v] = pair.split('=').map((s) => (s || '').trim());
      if (k && v) meta[k.toLowerCase()] = v;
    });
  }
  const reply = text.replace(/\[\[META:[^\]]*\]\]/gi, '').trim();
  return { reply, meta };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, model: MODEL, keyConfigured: Boolean(API_KEY) });
});

app.post('/api/chat', rateLimit, async (req, res) => {
  if (!API_KEY) {
    return res.status(500).json({ error: 'API key belum diatur. Isi AI_API_KEY di file .env lalu restart server.' });
  }

  const { messages, problem, hintLevel } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Pesan kosong.' });
  }

  // Bersihkan & batasi riwayat percakapan (hemat token + keamanan)
  const clean = messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));

  if (clean.length === 0 || clean[clean.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Format pesan tidak valid.' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);

  try {
    const r = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.5,
        max_tokens: 2000,
        reasoning_effort: 'low',
        messages: [{ role: 'system', content: buildSystemPrompt({ problem, hintLevel }) }, ...clean]
      })
    });

    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error('Error dari penyedia AI:', r.status, JSON.stringify(data).slice(0, 300));
      const msg =
        r.status === 401 ? 'API key tidak valid.' :
        r.status === 402 ? 'Saldo/kuota API habis. Cek akun penyedia AI kamu.' :
        r.status === 429 ? 'Kuota/rate limit penyedia AI tercapai. Coba lagi sebentar.' :
        'Penyedia AI mengembalikan error.';
      return res.status(502).json({ error: msg });
    }

    const raw = data?.choices?.[0]?.message?.content;
    if (!raw) return res.status(502).json({ error: 'Respons AI kosong.' });

    const { reply, meta } = parseMeta(raw);
    res.json({ reply, meta });
  } catch (err) {
    console.error(
      err.name === 'AbortError' ? 'Timeout ke penyedia AI' : 'Fetch gagal:',
      err.name,
      err.message,
      err.cause
    );
    res.status(504).json({ error: 'Gagal terhubung ke AI (timeout/jaringan).' });
  } finally {
    clearTimeout(timer);
  }
});

app.listen(PORT, () => {
  console.log(`Server jalan di http://localhost:${PORT}`);
  console.log(`Model: ${MODEL} | API key: ${API_KEY ? 'terisi' : 'BELUM DIISI (.env)'}`);
});