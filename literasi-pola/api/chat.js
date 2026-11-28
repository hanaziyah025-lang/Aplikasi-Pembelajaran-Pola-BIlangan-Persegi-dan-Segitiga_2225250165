import { buildSystemPrompt } from "../server/rmtPrompt.js";

const BASE_URL = (
  process.env.AI_BASE_URL ||
  "https://generativelanguage.googleapis.com/v1beta/openai"
).replace(/\/$/, "");
const MODEL = process.env.AI_MODEL || "gemini-2.5-flash";
const FALLBACK_MODEL = process.env.AI_FALLBACK_MODEL || "gemini-2.5-flash-lite";

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseMeta(text) {
  const m = text.match(/\[\[META:([^\]]*)\]\]/i);
  const meta = {};
  if (m) {
    m[1].split(";").forEach((pair) => {
      const [k, v] = pair.split("=").map((s) => (s || "").trim());
      if (k && v) meta[k.toLowerCase()] = v;
    });
  }
  const reply = text.replace(/\[\[META:[^\]]*\]\]/gi, "").trim();
  return { reply, meta };
}

async function callAI(apiKey, messages, budgetMs) {
  const started = Date.now();
  const plan = [MODEL, MODEL];
  if (FALLBACK_MODEL && FALLBACK_MODEL !== MODEL) plan.push(FALLBACK_MODEL);

  let last = null;
  for (let i = 0; i < plan.length; i++) {
    const remaining = budgetMs - (Date.now() - started);
    if (remaining < 5000) break;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(25000, remaining));
    try {
      const r = await fetch(`${BASE_URL}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: plan[i],
          temperature: 0.5,
          max_tokens: 2000,
          messages,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) return { ok: true, status: r.status, data };

      last = { ok: false, status: r.status, data };
      console.error(`Error AI (${plan[i]}):`, r.status, JSON.stringify(data).slice(0, 300));
      if (!RETRY_STATUS.has(r.status)) return last;
    } catch (err) {
      last = { ok: false, status: 0 };
      console.error(`Gagal fetch (${plan[i]}):`, err.name, err.message);
    } finally {
      clearTimeout(timer);
    }
    await sleep(1200);
  }
  return last || { ok: false, status: 0 };
}

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Metode tidak diizinkan." });
    }

    const apiKey = process.env.AI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "API key belum diatur di Vercel (AI_API_KEY)." });
    }

    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const { messages, problem, hintLevel } = body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Pesan kosong." });
    }

    const clean = messages
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));

    if (clean.length === 0 || clean[clean.length - 1].role !== "user") {
      return res.status(400).json({ error: "Format pesan tidak valid." });
    }

    const result = await callAI(
      apiKey,
      [{ role: "system", content: buildSystemPrompt({ problem, hintLevel }) }, ...clean],
      55000
    );

    if (!result.ok) {
      if (result.status === 0) {
        return res.status(504).json({ error: "Gagal terhubung ke AI (timeout/jaringan)." });
      }
      const msg =
        result.status === 401 || result.status === 403 ? "API key tidak valid." :
        result.status === 404 ? "Nama model tidak ditemukan. Cek AI_MODEL di Vercel." :
        result.status === 429 ? "Kuota/rate limit AI tercapai. Coba lagi sebentar." :
        result.status === 503 ? "Server AI sedang sibuk. Coba kirim lagi." :
        "Penyedia AI mengembalikan error.";
      return res.status(502).json({ error: msg });
    }

    const raw = result.data?.choices?.[0]?.message?.content;
    if (!raw) return res.status(502).json({ error: "Respons AI kosong." });

    const { reply, meta } = parseMeta(raw);
    return res.status(200).json({ reply, meta });
  } catch (e) {
    console.error("Handler error:", e);
    return res.status(500).json({ error: "Terjadi kesalahan di server." });
  }
}