import { useEffect, useRef, useState, type RefObject } from 'react'
import { Mic, Square, LoaderCircle, X } from 'lucide-react'
import type { Editor } from '@tiptap/react'
import { TextSelection } from '@tiptap/pm/state'
import { network, sessionAccess } from './shared'

const secondsLimit = 120
const languageKey = 'folio.dictation-language'
const speechEnabled = !!document.querySelector('meta[name=folio-speech][content=enabled]')
const secureUrl =
  document.querySelector<HTMLMetaElement>('meta[name=folio-install-origin]')?.content ||
  import.meta.env.VITE_FOLIO_DICTATION_URL
type Phase = 'closed' | 'unavailable' | 'requesting' | 'listening' | 'processing' | 'review' | 'error'

function preferredLanguage() {
  try {
    return localStorage.getItem(languageKey) || 'auto'
  } catch {
    return 'auto'
  }
}

// Decode the browser's own recording locally. The server accepts only 16 kHz
// signed mono samples, independent of the browser's audio container.
async function samples(blob: Blob) {
  const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer())
  const data = audio.getChannelData(0)
  const pcm = new ArrayBuffer(Math.min(data.length, secondsLimit * 16000) * 2)
  const view = new DataView(pcm)
  for (let i = 0; i < pcm.byteLength / 2; i++)
    view.setInt16(i * 2, Math.max(-32768, Math.min(32767, data[i] * 32768)), true)
  return pcm
}

export function Dictation({ body }: { body: RefObject<Editor | null> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const request = useRef<AbortController | null>(null)
  const clip = useRef<ArrayBuffer | null>(null)
  const language = useRef(preferredLanguage())
  const timer = useRef<number>(undefined)
  const target = useRef<{ editor: Editor; from: number; to: number; doc: Editor['state']['doc'] } | null>(
    null,
  )
  const [phase, setPhase] = useState<Phase>('closed')
  const [elapsed, time] = useState(0)
  const [draft, setDraft] = useState('')
  const [error, warn] = useState('')

  function release() {
    window.clearInterval(timer.current)
    const active = recorder.current
    recorder.current = null
    if (active && active.state !== 'inactive') active.stop()
    active?.stream.getTracks().forEach((track) => track.stop())
  }
  function dispose() {
    request.current?.abort()
    request.current = null
    release()
    clip.current = null
    target.current = null
  }
  function close() {
    dispose()
    dialog.current?.close()
    setPhase('closed')
    setDraft('')
  }
  useEffect(() => {
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', close)
    function hidden() {
      if (document.hidden && recorder.current) release()
      if (document.hidden && phase === 'requesting') close()
    }
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', close)
    }
  }, [phase])
  useEffect(() => dispose, [])

  function fail(message: string) {
    warn(message)
    setPhase('error')
  }
  async function transcribe() {
    const pcm = clip.current
    if (!pcm) return
    request.current?.abort()
    const control = new AbortController()
    request.current = control
    warn('')
    setPhase('processing')
    const timeout = setTimeout(() => control.abort(), 100000)
    try {
      const response = await fetch('/api/transcribe', {
        method: 'POST',
        signal: control.signal,
        headers: {
          'Content-Type': 'application/octet-stream',
          Authorization: 'Bearer ' + sessionAccess(),
          'X-Folio-Language': language.current,
        },
        body: pcm,
      })
      const result = await response.json()
      if (request.current !== control) return
      if (!response.ok || !result.text) {
        if (response.status === 422) clip.current = null
        fail(result.error || 'No speech detected. Try again.')
        return
      }
      setDraft(result.text)
      setPhase('review')
    } catch {
      if (request.current === control)
        fail('Could not reach the transcription service. Check your connection and retry.')
    } finally {
      clearTimeout(timeout)
    }
  }
  async function record() {
    request.current?.abort()
    const control = new AbortController()
    request.current = control
    release()
    clip.current = null
    warn('')
    time(0)
    setDraft('')
    setPhase('requesting')
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !window.OfflineAudioContext) {
      fail('This browser does not support microphone recording. Try a current browser over HTTPS.')
      return
    }
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true },
      })
      if (control.signal.aborted || document.hidden) {
        stream.getTracks().forEach((t) => t.stop())
        if (!control.signal.aborted) close()
        return
      }
      const active = new MediaRecorder(stream)
      recorder.current = active
      const chunks: Blob[] = []
      active.ondataavailable = (ev) => {
        if (ev.data.size) chunks.push(ev.data)
      }
      active.onerror = () => {
        if (control.signal.aborted) return
        control.abort()
        release()
        fail('Recording was interrupted. Try again.')
      }
      active.onstop = async () => {
        if (control.signal.aborted) return
        release()
        setPhase('processing')
        try {
          const pcm = await samples(new Blob(chunks, { type: active.mimeType }))
          if (control.signal.aborted) return
          clip.current = pcm
          await transcribe()
        } catch {
          if (!control.signal.aborted)
            fail('Could not read the recording. Speak for at least one second and try again.')
        }
      }
      active.start()
      const start = performance.now()
      setPhase('listening')
      timer.current = window.setInterval(() => {
        const seconds = Math.floor((performance.now() - start) / 1000)
        time(seconds)
        if (seconds >= secondsLimit) release()
      }, 250)
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop())
      if (control.signal.aborted) return
      release()
      fail(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone access is blocked. Allow microphone access for Folio in your browser’s site settings, then try again.'
          : 'Could not open your microphone. Check the input device and try again.',
      )
    }
  }

  // Read the native range before a touch moves focus from the editor to
  // the microphone. Android can report the caret before ProseMirror does.
  function rememberTarget() {
    const editor = body.current
    if (!editor || editor.isDestroyed) return
    const { doc, selection } = editor.state
    let { from, to } = editor.view.hasFocus() ? selection : TextSelection.atEnd(doc)
    const sel = window.getSelection()
    if (
      sel?.rangeCount &&
      editor.view.dom.contains(sel.anchorNode) &&
      editor.view.dom.contains(sel.focusNode)
    ) {
      const range = sel.getRangeAt(0)
      const start = editor.view.posAtDOM(range.startContainer, range.startOffset)
      const end = editor.view.posAtDOM(range.endContainer, range.endOffset)
      if (start >= 0 && end >= start && end <= doc.content.size) {
        from = start
        to = end
      }
    }
    target.current = { editor, from, to, doc }
  }
  function start() {
    if (!target.current || target.current.editor !== body.current) rememberTarget()
    if (!target.current) return
    dialog.current?.showModal()
    if (!network || !speechEnabled || !window.isSecureContext) {
      setPhase('unavailable')
      return
    }
    void record()
  }
  function insert() {
    if (!target.current || !draft.trim()) return
    const { editor, doc, from, to } = target.current
    if (editor !== body.current || editor.isDestroyed || !editor.state.doc.eq(doc)) {
      warn('The page changed while you were dictating. Copy your transcript before closing.')
      return
    }
    const before = doc.resolve(from).nodeBefore?.text || ''
    const after = doc.resolve(to).nodeAfter?.text || ''
    const value = draft.trim()
    const left = before && !/[\s([{]$/.test(before) && !/^[,.;:!?]/.test(value) ? ' ' : ''
    const right = after && !/^[\s.,;:!?)}\]]/.test(after) ? ' ' : ''
    // Keep the transcript literal, including any markup or angle brackets.
    const tr = editor.state.tr.insertText(left + value + right, from, to)
    const end = tr.mapping.map(to, 1)
    tr.setSelection(TextSelection.create(tr.doc, end))
    close()
    editor.view.dispatch(tr.scrollIntoView())
    editor.view.focus()
  }
  const replacing = target.current?.from !== target.current?.to
  return (
    <>
      <button
        className="icon dictate"
        aria-label="Dictate"
        title="Dictate"
        onPointerDown={(ev) => {
          rememberTarget()
          ev.preventDefault()
        }}
        onPointerCancel={() => {
          target.current = null
        }}
        onClick={() => {
          warn('')
          start()
        }}
      >
        <Mic size={19} />
      </button>
      <dialog
        ref={dialog}
        className="modal dictation"
        aria-label="Dictation"
        onCancel={(ev) => {
          ev.preventDefault()
          close()
        }}
      >
        <div className="modal-title">
          <span>
            <Mic size={19} />
            Dictation
          </span>
          <button className="icon" title="Close dictation" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {phase === 'unavailable' ? (
          <>
            {!network && !secureUrl ? (
              <p>
                Dictation requires a shared workspace. Open Settings and connect to your HTTPS Folio server.
              </p>
            ) : network && window.isSecureContext && !speechEnabled ? (
              <p>Dictation is unavailable on this server. Configure Whisper to enable it.</p>
            ) : (
              <p>Microphone input needs the secure Folio workspace. Open the HTTPS address.</p>
            )}
            {secureUrl && secureUrl !== location.origin && (
              <a href={secureUrl} target="_blank" rel="noopener noreferrer">
                Open secure Folio
              </a>
            )}
          </>
        ) : (
          <>
            {phase === 'requesting' && <p role="status">Waiting for microphone permission…</p>}
            {phase === 'listening' && (
              <>
                <div className="recording">
                  <span role="status">Recording</span>
                  <time>
                    {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')} / 2:00
                  </time>
                </div>
                <p>
                  Your Folio server transcribes the audio when you stop. Only the text you insert is saved.
                </p>
              </>
            )}
            {phase === 'processing' && (
              <p role="status" className="processing">
                <LoaderCircle size={18} />
                Transcribing on your server…
              </p>
            )}
            {phase === 'review' && (
              <textarea
                value={draft}
                aria-label="Transcript"
                rows={5}
                onChange={(ev) => {
                  clip.current = null
                  setDraft(ev.target.value)
                }}
              />
            )}
            {error && (phase === 'error' || phase === 'review') && <p role="alert">{error}</p>}
            {(phase === 'listening' || phase === 'error' || phase === 'review') && (
              <label>
                Spoken language
                <select
                  disabled={phase === 'review' && !clip.current}
                  defaultValue={language.current}
                  onChange={(ev) => {
                    language.current = ev.target.value
                    try {
                      localStorage.setItem(languageKey, language.current)
                    } catch {}
                    if (phase === 'review' && clip.current) void transcribe()
                  }}
                >
                  <option value="auto">Auto-detect</option>
                  <option value="en">English</option>
                  <option value="pt">Português</option>
                </select>
              </label>
            )}
            <div className="controls">
              <button onClick={close}>Cancel</button>
              {phase === 'listening' && (
                <button className="primary red" onClick={release}>
                  <Square size={13} fill="currentColor" />
                  Stop
                </button>
              )}
              {phase === 'error' && clip.current && <button onClick={transcribe}>Retry</button>}
              {(phase === 'review' || phase === 'error') && (
                <button onClick={record}>{phase === 'review' ? 'Re-record' : 'Record again'}</button>
              )}
              {phase === 'review' && (
                <button disabled={!draft.trim()} className="primary" onClick={insert}>
                  {replacing ? 'Replace selection' : 'Insert'}
                </button>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  )
}
