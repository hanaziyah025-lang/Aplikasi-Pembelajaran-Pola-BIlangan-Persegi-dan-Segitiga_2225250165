const { buildSystemPrompt } = require('../server/rmtPrompt');

const API_KEY = process.env.AI_API_KEY;
const BASE_URL = (process.env.AI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/$/, '');
const MODEL = process.env.AI_MODEL || 'gemini-3.8-flash';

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

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Metode tidak diizinkan.' });
  }
  if (!API_KEY) {
    return res.status(500).json({ error: 'API key belum diatur di Vercel (AI_API_KEY).' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const { messages, problem, hintLevel } = body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Pesan kosong.' });
  }

  const clean = messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));

  if (clean.length === 0 || clean[clean.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Format pesan tidak valid.' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55000);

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
        r.status === 401 || r.status === 403 ? 'API key tidak valid.' :
        r.status === 402 ? 'Saldo/kuota API habis. Cek akun penyedia AI.' :
        r.status === 429 ? 'Kuota/rate limit penyedia AI tercapai. Coba lagi sebentar.' :
        'Penyedia AI mengembalikan error.';
      return res.status(502).json({ error: msg });
    }

    const raw = data?.choices?.[0]?.message?.content;
    if (!raw) return res.status(502).json({ error: 'Respons AI kosong.' });

    const { reply, meta } = parseMeta(raw);
    return res.status(200).json({ reply, meta });
  } catch (err) {
    console.error(
      err.name === 'AbortError' ? 'Timeout ke penyedia AI' : 'Fetch gagal:',
      err.name, err.message, err.cause
    );
    return res.status(504).json({ error: 'Gagal terhubung ke AI (timeout/jaringan).' });
  } finally {
    clearTimeout(timer);
  }
};