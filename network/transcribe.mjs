import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

const model = process.env.WHISPER_MODEL
const cli = process.env.WHISPER_CLI
export const speechEnabled = Boolean(model && cli && existsSync(model) && existsSync(cli))
const sampleRate = 16000
const limit = sampleRate * 2 * 120
let busy = false

// Build the WAV container here so the decoder only sees bounded, mono PCM.
function wave(pcm) {
  const header = Buffer.alloc(44)
  header.write('RIFF')
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

function recognize(audio, language, res) {
  return new Promise((resolve, reject) => {
    const task = spawn(
      cli,
      [
        '-m',
        model,
        '-l',
        language,
        '-t',
        '3',
        '-ng',
        '-nt',
        '-np',
        '-nf',
        '-sns',
        '-otxt',
        '-of',
        '-',
        '-f',
        '-',
      ],
      {
        stdio: ['pipe', 'pipe', 'ignore'],
        timeout: 90000,
        killSignal: 'SIGKILL',
      },
    )
    let output = ''
    const cancel = () => {
      task.kill('SIGKILL')
    }
    res.once('close', cancel)
    task.stdout.setEncoding('utf8')
    task.stdout.on('data', (text) => {
      output += text
      if (output.length > 64000) cancel()
    })
    task.stdin.on('error', cancel)
    task.once('error', reject)
    task.once('close', (code) => {
      res.off('close', cancel)
      if (code !== 0) reject(Error('Recognition failed'))
      else resolve(output.replace(/\s+/g, ' ').trim())
    })
    task.stdin.end(audio)
  })
}

export async function transcribe(req, res, send) {
  if (req.method !== 'POST') return send(405, { error: 'Use POST' })
  if (!speechEnabled) return send(503, { error: 'Dictation is unavailable on this server.' })
  const language = req.headers['x-folio-language'] || 'auto'
  if (!['auto', 'pt', 'en'].includes(language)) return send(400, { error: 'Unsupported language.' })
  if (req.headers['content-type'] !== 'application/octet-stream')
    return send(415, { error: 'Expected PCM audio.' })
  if (Number(req.headers['content-length']) > limit)
    return send(413, { error: 'Record at most two minutes.' })
  if (busy) return send(429, { error: 'Another recording is being transcribed. Try again shortly.' })
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > limit) return send(413, { error: 'Record at most two minutes.' })
    chunks.push(chunk)
  }
  if (bytes % 2 || bytes < sampleRate)
    return send(422, { error: 'Recording too short. Speak for at least a second.' })
  const pcm = Buffer.concat(chunks)
  let audible = 0
  for (let i = 0; i < bytes; i += 2) if (Math.abs(pcm.readInt16LE(i)) > 100) audible++
  if (audible < 400) return send(422, { error: 'No speech detected. Check your microphone and try again.' })
  if (busy) return send(429, { error: 'Another recording is being transcribed. Try again shortly.' })
  if (res.destroyed) return
  busy = true
  try {
    const text = await recognize(wave(pcm), language, res)
    if (!text) return send(422, { error: 'No speech detected. Please try again.' })
    return send(200, { text })
  } catch {
    if (!res.destroyed) return send(503, { error: 'Could not transcribe this clip. Try again.' })
  } finally {
    busy = false
  }
}
