import 'dotenv/config'
import express from 'express'
import { buildSystemPrompt } from './rmtPrompt.js'

const app = express()
app.use(express.json({ limit: '50kb' }))

const API_KEY = process.env.AI_API_KEY || process.env.DEEPSEEK_API_KEY
const BASE_URL = (process.env.AI_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '')
const MODEL = process.env.AI_MODEL || 'deepseek-chat'
const PORT = process.env.PORT || 3000

const hits = new Map()
function rateLimit(req, res, next) {
  const now = Date.now()
  const recentHits = (hits.get(req.ip) || []).filter((time) => now - time < 60000)
  if (recentHits.length >= 20) {
    return res.status(429).json({ error: 'Terlalu banyak permintaan. Tunggu sebentar ya.' })
  }
  recentHits.push(now)
  hits.set(req.ip, recentHits)
  next()
}

function parseMeta(text) {
  const match = text.match(/\[\[META:([^\]]*)\]\]/i)
  const meta = {}
  if (match) {
    match[1].split(';').forEach((pair) => {
      const [key, value] = pair.split('=').map((part) => (part || '').trim())
      if (key && value) meta[key.toLowerCase()] = value
    })
  }
  const reply = text.replace(/\[\[META:[^\]]*\]\]/gi, '').trim()
  return { reply, meta }
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, model: MODEL, keyConfigured: Boolean(API_KEY) })
})

app.post('/api/chat', rateLimit, async (req, res) => {
  if (!API_KEY) {
    return res.status(500).json({ error: 'API key belum diatur. Isi AI_API_KEY di file .env lalu restart server.' })
  }

  const { messages, problem, hintLevel } = req.body || {}
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Pesan kosong.' })
  }

  const clean = messages
    .filter((message) => message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string')
    .slice(-12)
    .map((message) => ({ role: message.role, content: message.content.slice(0, 2000) }))

  if (clean.length === 0 || clean[clean.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Format pesan tidak valid.' })
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 40000)

  try {
    const response = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.5,
        max_tokens: 600,
        messages: [{ role: 'system', content: buildSystemPrompt({ problem, hintLevel }) }, ...clean],
      }),
    })

    const responseBody = await response.text()
    let data = {}
    try {
      data = responseBody ? JSON.parse(responseBody) : {}
    } catch {}
    if (!response.ok) {
      const safeBody = responseBody
        .replaceAll(API_KEY, '[REDACTED]')
        .replace(/authorization\s*[:=]\s*bearer\s+[^\s"',}]+/gi, 'Authorization: [REDACTED]')
      console.error('Error dari penyedia AI:', response.status, safeBody)
      const message =
        response.status === 401 ? 'API key tidak valid.' :
        response.status === 402 ? 'Saldo/kuota API habis. Cek akun penyedia AI kamu.' :
        response.status === 429 ? 'Kuota/rate limit penyedia AI tercapai. Coba lagi sebentar.' :
        'Penyedia AI mengembalikan error.'
      return res.status(502).json({ error: message })
    }

    const raw = data?.choices?.[0]?.message?.content
    if (!raw) return res.status(502).json({ error: 'Respons AI kosong.' })

    const { reply, meta } = parseMeta(raw)
    res.json({ reply, meta })
  } catch (error) {
    console.error(error.name === 'AbortError' ? 'Timeout ke penyedia AI' : 'Error saat memanggil AI:', {
      name: error.name,
      message: error.message,
      ...(error.cause === undefined ? {} : { cause: error.cause }),
    })
    res.status(504).json({ error: 'Gagal terhubung ke AI (timeout/jaringan).' })
  } finally {
    clearTimeout(timer)
  }
})

app.listen(PORT, () => {
  console.log(`Server jalan di http://localhost:${PORT}`)
  console.log(`Model: ${MODEL} | API key: ${API_KEY ? 'terisi' : 'BELUM DIISI (.env)'}`)
})
