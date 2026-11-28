const STEPS = [
  { n: 1, f: 1, t: 'Alat kognitif' },
  { n: 2, f: 1, t: 'Definisikan masalah' },
  { n: 3, f: 2, t: 'Konsep dasar' },
  { n: 4, f: 2, t: 'Pola & hubungan' },
  { n: 5, f: 2, t: 'Alat matematis' },
  { n: 6, f: 3, t: 'Praktik & refleksi' }
];
const PHASE_NAME = { 1: 'I - Pengembangan Kognitif', 2: 'II - Konten sebagai Proses', 3: 'III - Praktik Konstruksi' };
const LOAD_NAME = { intrinsik: 'Intrinsik', ekstrane: 'Extraneous', germane: 'Germane' };

const $ = (id) => document.getElementById(id);
let messages = [];   // riwayat {role, content}
let log = [];        // log lengkap untuk penelitian (dengan meta)
let hintLevel = 0;
let problem = '';
let busy = false;

// --- Render indikator 6 langkah RMT ---
$('phases').innerHTML = STEPS.map(
  (s) => `<div class="step f${s.f}" data-n="${s.n}">${s.n}<br><span class="t">${s.t}</span></div>`
).join('');

function setMeta(meta) {
  if (!meta) return;
  const step = parseInt(meta.langkah, 10);
  document.querySelectorAll('.step').forEach((el) => {
    el.classList.toggle('active', parseInt(el.dataset.n, 10) === step);
  });
  if (meta.fase) $('phaseLabel').textContent = 'Fase: ' + (PHASE_NAME[meta.fase] || meta.fase);
  if (meta.beban) $('loadLabel').textContent = 'Beban: ' + (LOAD_NAME[meta.beban] || meta.beban);
}

function addBubble(text, cls) {
  const d = document.createElement('div');
  d.className = 'bubble ' + cls;
  d.textContent = text; // textContent => aman dari XSS
  $('chat').appendChild(d);
  $('chat').scrollTop = $('chat').scrollHeight;
  return d;
}

function updateHint() { $('hintLabel').textContent = `Petunjuk: ${hintLevel}/4`; }

async function send(text) {
  text = (text || '').trim();
  if (!text || busy) return;
  busy = true;
  $('sendBtn').disabled = true;

  addBubble(text, 'user');
  messages.push({ role: 'user', content: text });
  log.push({ time: new Date().toISOString(), role: 'user', content: text, hintLevel });
  const typing = addBubble('Asisten sedang berpikir…', 'bot');

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, problem, hintLevel })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Terjadi kesalahan.');

    typing.textContent = data.reply;
    messages.push({ role: 'assistant', content: data.reply });
    log.push({ time: new Date().toISOString(), role: 'assistant', content: data.reply, meta: data.meta });
    setMeta(data.meta);
  } catch (e) {
    typing.className = 'bubble err';
    typing.textContent = '⚠️ ' + e.message;
    messages.pop(); // batalkan pesan terakhir agar bisa dikirim ulang
  } finally {
    busy = false;
    $('sendBtn').disabled = false;
    $('chat').scrollTop = $('chat').scrollHeight;
  }
}

$('startBtn').onclick = () => {
  problem = $('problem').value.trim();
  if (problem.length < 5) { alert('Tulis soalnya dulu ya.'); return; }
  $('setup').classList.add('hidden');
  $('chatCard').classList.remove('hidden');
  hintLevel = 0; updateHint();
  send('Saya ingin mengerjakan soal ini. Tolong bimbing saya selangkah demi selangkah.');
};

$('sendBtn').onclick = () => { const v = $('msg').value; $('msg').value = ''; send(v); };
$('msg').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('sendBtn').click(); }
});
document.querySelectorAll('.quick button[data-q]').forEach((b) => (b.onclick = () => send(b.dataset.q)));
$('hintBtn').onclick = () => {
  hintLevel = Math.min(4, hintLevel + 1); updateHint();
  send('Saya masih kesulitan. Tolong beri petunjuk yang lebih jelas (tanpa jawaban akhir).');
};

$('exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify({ problem, log }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'riwayat-rmt-' + Date.now() + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
};

$('resetBtn').onclick = () => {
  if (!confirm('Mulai soal baru? Riwayat chat akan dihapus (unduh dulu jika perlu).')) return;
  messages = []; log = []; hintLevel = 0; problem = '';
  $('chat').innerHTML = '';
  $('problem').value = '';
  document.querySelectorAll('.step').forEach((el) => el.classList.remove('active'));
  $('phaseLabel').textContent = 'Fase: –'; $('loadLabel').textContent = 'Beban: –';
  $('chatCard').classList.add('hidden');
  $('setup').classList.remove('hidden');
};
