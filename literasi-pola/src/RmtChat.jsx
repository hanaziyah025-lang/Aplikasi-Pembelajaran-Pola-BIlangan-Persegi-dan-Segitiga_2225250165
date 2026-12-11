import { useRef, useState } from 'react'

const STEPS = [
  { number: 1, phase: 1, title: 'Alat kognitif' },
  { number: 2, phase: 1, title: 'Definisikan masalah' },
  { number: 3, phase: 2, title: 'Konsep dasar' },
  { number: 4, phase: 2, title: 'Pola & hubungan' },
  { number: 5, phase: 2, title: 'Alat matematis' },
  { number: 6, phase: 3, title: 'Praktik & refleksi' },
]
const PHASE_NAMES = {
  1: 'I - Pengembangan Kognitif',
  2: 'II - Konten sebagai Proses',
  3: 'III - Praktik Konstruksi',
}
const LOAD_NAMES = { intrinsik: 'Intrinsik', ekstrane: 'Extraneous', germane: 'Germane' }
const START_MESSAGE = 'Saya ingin mengerjakan soal ini. Tolong bimbing saya selangkah demi selangkah.'

export default function RmtChat({ back }) {
  const [problem, setProblem] = useState('')
  const [draftProblem, setDraftProblem] = useState('')
  const [messages, setMessages] = useState([])
  const [log, setLog] = useState([])
  const [hintLevel, setHintLevel] = useState(0)
  const [meta, setMeta] = useState(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [started, setStarted] = useState(false)
  const chatEndRef = useRef(null)

  const send = async (text, selectedProblem = problem, level = hintLevel, displayText = text) => {
    const content = text.trim()
    const displayedContent = displayText.trim()
    if (!content || !displayedContent || busy) return

    setBusy(true)
    setError('')
    const userMessage = { role: 'user', content: displayedContent, apiContent: content }
    const history = [
      ...messages.map((message) => ({
        role: message.role,
        content: message.apiContent || message.content,
      })),
      { role: 'user', content },
    ]
    setMessages((current) => [...current, userMessage, { role: 'assistant', content: 'Asisten sedang berpikir…', pending: true }])
    setLog((current) => [...current, { time: new Date().toISOString(), role: 'user', content: displayedContent, hintLevel: level }])

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history, problem: selectedProblem, hintLevel: level }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Terjadi kesalahan.')
      if (typeof data.reply !== 'string' || !data.reply) throw new Error('Respons AI kosong.')

      setMessages((current) => current.map((message, index) => (
        index === current.length - 1 && message.pending
          ? { role: 'assistant', content: data.reply }
          : message
      )))
      setLog((current) => [...current, { time: new Date().toISOString(), role: 'assistant', content: data.reply, meta: data.meta }])
      setMeta(data.meta || null)
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : 'Terjadi kesalahan saat menghubungi AI.'
      setError(message)
      setMessages((current) => current.map((item, index) => (
        index === current.length - 1 && item.pending
          ? { role: 'assistant', content: `⚠️ ${message}`, failed: true }
          : item
      )))
    } finally {
      setBusy(false)
      requestAnimationFrame(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }))
    }
  }

  const start = () => {
    const text = draftProblem.trim()
    if (text.length < 5) {
      setError('Tulis soal minimal 5 karakter dulu, ya.')
      return
    }
    setProblem(text)
    setStarted(true)
    setHintLevel(0)
    send(START_MESSAGE, text, 0, text)
  }

  const sendDraft = () => {
    const text = draft
    setDraft('')
    send(text)
  }

  const requestMoreHint = () => {
    const nextLevel = Math.min(4, hintLevel + 1)
    setHintLevel(nextLevel)
    send('Saya masih kesulitan. Tolong beri petunjuk yang lebih jelas (tanpa jawaban akhir).', problem, nextLevel)
  }

  const downloadHistory = () => {
    const blob = new Blob([JSON.stringify({ problem, log }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `riwayat-rmt-${Date.now()}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const reset = () => {
    if (!window.confirm('Mulai soal baru? Riwayat chat akan dihapus (unduh dulu jika perlu).')) return
    setMessages([])
    setLog([])
    setHintLevel(0)
    setProblem('')
    setDraftProblem('')
    setDraft('')
    setMeta(null)
    setError('')
    setStarted(false)
  }

  return (
    <section className="rmt-page">
      <header className="rmt-header">
        <p className="welcome-eyebrow">ASISTEN BELAJAR</p>
        <h1>🧮 Tanya AI</h1>
        <p>Asisten Belajar RMT membimbingmu mengerjakan soal Literasi Matematis, selangkah demi selangkah.</p>
      </header>

      {!started ? (
        <section className="card rmt-setup">
          <label htmlFor="rmt-problem">Soal yang sedang kamu kerjakan</label>
          <textarea
            id="rmt-problem"
            rows="4"
            value={draftProblem}
            onChange={(event) => setDraftProblem(event.target.value)}
            placeholder="Tempel atau ketik soal di sini..."
          />
          {error && <p className="warn" role="alert">{error}</p>}
          <button type="button" onClick={start}>Mulai dibimbing</button>
          <button className="ghost back-button" type="button" onClick={back}>Kembali</button>
        </section>
      ) : (
        <section className="card rmt-chat-card">
          <div className="rmt-steps" aria-label="Tahapan RMT">
            {STEPS.map((step) => (
              <div
                key={step.number}
                className={`rmt-step phase-${step.phase}${Number(meta?.langkah) === step.number ? ' active' : ''}`}
                aria-current={Number(meta?.langkah) === step.number ? 'step' : undefined}
                title={`Langkah ${step.number}: ${step.title}`}
              >
                <strong>{step.number}</strong>
                <span>{step.title}</span>
              </div>
            ))}
          </div>
          <div className="rmt-status" aria-live="polite">
            <span>Fase: {meta?.fase ? (PHASE_NAMES[meta.fase] || meta.fase) : '–'}</span>
            <span>Beban: {meta?.beban ? (LOAD_NAMES[meta.beban] || meta.beban) : '–'}</span>
            <span>Petunjuk: {hintLevel}/4</span>
          </div>

          <div className="rmt-messages" aria-live="polite" aria-label="Riwayat percakapan">
            {messages.map((message, index) => (
              <div
                key={`${index}-${message.role}`}
                className={`rmt-bubble ${message.role === 'user' ? 'user' : 'assistant'}${message.failed ? ' failed' : ''}`}
              >
                {message.content}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          {error && <p className="warn" role="alert">{error}</p>}

          <div className="rmt-quick">
            <button type="button" className="ghost" disabled={busy} onClick={() => send('Saya bingung, tolong bantu saya mulai.')}>😕 Saya bingung</button>
            <button type="button" className="ghost" disabled={busy || hintLevel >= 4} onClick={requestMoreHint}>💡 Beri petunjuk lebih</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => send('Tolong cek cara berpikir saya.')}>✅ Cek cara saya</button>
          </div>
          <span className="rmt-hint-label">Petunjuk: {hintLevel}/4</span>

          <div className="rmt-input-row">
            <textarea
              rows="2"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  sendDraft()
                }
              }}
              placeholder="Tulis jawaban atau pertanyaanmu..."
              aria-label="Pesan untuk Asisten Belajar RMT"
            />
            <button type="button" disabled={busy || !draft.trim()} onClick={sendDraft}>Kirim</button>
          </div>
          <div className="rmt-tools">
            <button type="button" className="ghost" onClick={downloadHistory}>⬇️ Unduh riwayat (JSON)</button>
            <button type="button" className="ghost" onClick={reset}>🔄 Soal baru</button>
          </div>
          <button className="ghost back-button" type="button" onClick={back}>Kembali ke beranda</button>
        </section>
      )}
    </section>
  )
}
