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
const FALLBACK_MODEL = process.env.AI_FALLBACK_MODEL || 'gemini-3.7-flash';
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

// ---- Panggil AI dengan percobaan ulang + model cadangan ----
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callAI(messages, budgetMs) {
  const started = Date.now();
  const plan = [MODEL, MODEL];
  if (FALLBACK_MODEL && FALLBACK_MODEL !== MODEL) plan.push(FALLBACK_MODEL, FALLBACK_MODEL);

  let last = null;
  for (let i = 0; i < plan.length; i++) {
    const remaining = budgetMs - (Date.now() - started);
    if (remaining < 5000) break;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(30000, remaining));
    try {
      const r = await fetch(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${API_KEY}`
        },
        body: JSON.stringify({
          model: plan[i],
          temperature: 0.5,
          max_tokens: 2000,
          reasoning_effort: 'low',
          messages
        })
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) return { ok: true, status: r.status, data };

      last = { ok: false, status: r.status, data };
      console.error(`Error dari penyedia AI (${plan[i]}):`, r.status, JSON.stringify(data).slice(0, 300));
      if (!RETRY_STATUS.has(r.status)) return last;
    } catch (err) {
      last = { ok: false, status: 0 };
      console.error(
        err.name === 'AbortError' ? `Timeout (${plan[i]})` : `Fetch gagal (${plan[i]}):`,
        err.name, err.message, err.cause
      );
    } finally {
      clearTimeout(timer);
    }
    await sleep(1500);
  }
  return last || { ok: false, status: 0 };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, model: MODEL, fallback: FALLBACK_MODEL, keyConfigured: Boolean(API_KEY) });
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

  const result = await callAI(
    [{ role: 'system', content: buildSystemPrompt({ problem, hintLevel }) }, ...clean],
    90000
  );

  if (!result.ok) {
    if (result.status === 0) {
      return res.status(504).json({ error: 'Gagal terhubung ke AI (timeout/jaringan).' });
    }
    const msg =
      result.status === 401 || result.status === 403 ? 'API key tidak valid.' :
      result.status === 402 ? 'Saldo/kuota API habis. Cek akun penyedia AI kamu.' :
      result.status === 429 ? 'Kuota/rate limit penyedia AI tercapai. Coba lagi sebentar.' :
      result.status === 503 ? 'Server AI sedang sibuk. Coba kirim lagi beberapa detik lagi.' :
      'Penyedia AI mengembalikan error.';
    return res.status(502).json({ error: msg });
  }

  const raw = result.data?.choices?.[0]?.message?.content;
  if (!raw) return res.status(502).json({ error: 'Respons AI kosong.' });

  const { reply, meta } = parseMeta(raw);
  res.json({ reply, meta });
});

app.listen(PORT, () => {
  console.log(`Server jalan di http://localhost:${PORT}`);
  console.log(`Model: ${MODEL} | Cadangan: ${FALLBACK_MODEL} | API key: ${API_KEY ? 'terisi' : 'BELUM DIISI (.env)'}`);
});