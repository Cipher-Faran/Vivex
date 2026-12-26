// Voice mode for the agent: the agent reads questions and feedback aloud in
// the chosen language, and speech recognition lets the student answer by voice
// (English or Roman Urdu mixed with English).
//
// Website: browser speech synthesis and Web Speech recognition (Google voices
// in Chrome). Desktop (Tauri/WebView2): the free Microsoft Edge neural voice
// from the Rust backend comes first (no API key, needs internet), then Gemini
// speech with the student's own key, then the browser voices.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { getUserKeys } from './key'
import { invokeNative, isDesktop } from './native'
import type { NativeResult } from './native'
import type { Lang } from './usePrefs'

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

// Questions can hold inline code and line references; say them like a person.
function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' code block ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[*_#>|]/g, ' ')
    .replace(/\bBefore:\s*/gi, 'Before. ')
    .replace(/\bAfter:\s*/gi, 'After. ')
    .replace(/\bLine (\d+):/g, 'Line $1.')
    .replace(/\s+/g, ' ')
    .trim()
}

// Short Roman Urdu spellings that a device voice reads wrong. Only whole words
// are replaced, and only in bilingual mode.
const ROMAN_FIX: Record<string, string> = {
  par: 'parr',
  hy: 'hai',
  hai: 'hai',
  kr: 'kar',
  krna: 'karna',
  krny: 'karne',
  nhi: 'nahi',
  nae: 'nahi',
  kyun: 'kyon',
  q: 'kyun',
  mein: 'mein',
  me: 'mein',
  ap: 'aap',
  tum: 'tum',
  hoga: 'hoga',
  kia: 'kya',
  kya: 'kya',
  rha: 'raha',
  rhe: 'rahe',
  rhi: 'rahi',
  hyn: 'hain',
  hain: 'hain',
  ho: 'ho',
  wala: 'wala',
  waly: 'waale',
  btao: 'batao',
  bta: 'bata',
  smjh: 'samajh',
  idhr: 'idhar',
  udhr: 'udhar',
}

// The browser fallback voice only understands Latin letters, so the Roman Urdu
// words are respelled the way a device voice says them.
function normalizeRoman(text: string, lang: Lang): string {
  if (lang !== 'bilingual') return text
  return text
    .split(/(\s+)/)
    .map((part) => {
      const key = part.toLowerCase().replace(/[.,!?;:]+$/, '')
      const fix = ROMAN_FIX[key]
      return fix ? part.replace(part.slice(0, key.length), fix) : part
    })
    .join('')
}

// Roman Urdu is Latin text that an English voice spells letter by letter, so a
// voice that knows the sounds of Urdu, Hindi or Pakistani English must win over
// a Google English voice. Male voices are preferred for the examiner.
const MALE_HINTS = ['asad', 'ravi', 'hemant', 'prabhat', 'faiz', 'charon', 'iapethus', 'daniel', 'david', 'guy', 'ryan', 'george', 'adam']

function scoreVoice(voice: SpeechSynthesisVoice, lang: Lang): number {
  const code = voice.lang.toLowerCase()
  const name = voice.name.toLowerCase()
  let score = 0
  if (lang === 'bilingual') {
    if (code.startsWith('ur')) score = 40
    else if (code.startsWith('hi')) score = 32
    else if (code.startsWith('en-in') || code.startsWith('en-pk')) score = 26
    else if (code.startsWith('en')) score = 8
  } else if (code.startsWith('en-us')) score = 5
  else if (code.startsWith('en-gb')) score = 4
  else if (code.startsWith('en')) score = 3
  if (score === 0) return 0
  if (name.includes('google')) score += 6
  if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 5
  if (MALE_HINTS.some((hint) => name.includes(hint))) score += 3
  if (name.includes('aria') || name.includes('jenny') || name.includes('zira') || name.includes('samantha')) {
    score += 1
  }
  return score
}

function pickVoice(lang: Lang): SpeechSynthesisVoice | null {
  try {
    const voices = window.speechSynthesis.getVoices()
    if (!voices.length) return null
    const ranked = [...voices].sort((a, b) => scoreVoice(b, lang) - scoreVoice(a, lang))
    return ranked[0] && scoreVoice(ranked[0], lang) > 0 ? ranked[0] : null
  } catch {
    return null
  }
}

type SpeakOptions = { onStart?: () => void; onEnd?: () => void }

let speakToken = 0
let currentAudio: HTMLAudioElement | null = null
let currentUrl: string | null = null

function stopAudio() {
  if (currentAudio) {
    try {
      currentAudio.pause()
    } catch {
      // Already stopped.
    }
    currentAudio = null
  }
  if (currentUrl) {
    URL.revokeObjectURL(currentUrl)
    currentUrl = null
  }
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

// Wrap raw 16-bit mono PCM in a WAV header so the browser can play it.
function pcmToWav(base64: string, rate: number): Blob {
  const pcm = base64ToBytes(base64)
  const header = new ArrayBuffer(44)
  const view = new DataView(header)
  const writeText = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i))
  }
  writeText(0, 'RIFF')
  view.setUint32(4, 36 + pcm.length, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeText(36, 'data')
  view.setUint32(40, pcm.length, true)
  return new Blob([header, pcm], { type: 'audio/wav' })
}

function audioBlobFromReply(reply: { audio: string; mime?: string; rate?: number }): Blob | null {
  const mime = (reply.mime ?? '').toLowerCase()
  if (mime.includes('wav')) return new Blob([base64ToBytes(reply.audio)], { type: 'audio/wav' })
  const rate = Number(reply.rate)
  return pcmToWav(reply.audio, Number.isFinite(rate) && rate > 0 ? rate : 24000)
}

// Play one clip. Returns false when the browser refused to play it.
async function playBlob(blob: Blob, options: SpeakOptions): Promise<boolean> {
  try {
    const url = URL.createObjectURL(blob)
    const audio = new Audio(url)
    currentAudio = audio
    currentUrl = url
    audio.onplay = () => options.onStart?.()
    audio.onended = () => {
      if (currentAudio === audio) currentAudio = null
      if (currentUrl === url) currentUrl = null
      URL.revokeObjectURL(url)
      options.onEnd?.()
    }
    audio.onerror = () => {
      if (currentAudio === audio) currentAudio = null
      if (currentUrl === url) currentUrl = null
      URL.revokeObjectURL(url)
      options.onEnd?.()
    }
    await audio.play()
    return true
  } catch {
    // Playback blocked or bad audio: the caller uses the next voice.
    return false
  }
}

// Default desktop voice: the free Microsoft Edge neural voice from the Rust
// backend. It needs no API key, only an internet connection. The Pakistani
// male voice (ur-PK-AsadNeural) reads Roman Urdu in one natural voice.
// Returns true when the request was handled (played, or cancelled meanwhile).
async function speakEdge(clean: string, lang: Lang, options: SpeakOptions, token: number): Promise<boolean> {
  if (!isDesktop()) return false
  const reply = await invokeNative<{ audio: string; mime?: string }>('voice', {
    body: { text: clean, lang },
  })
  if (token !== speakToken) return true
  if (!reply || !reply.ok || !reply.data.audio) return false
  const blob = audioBlobFromReply(reply.data)
  if (!blob) return false
  return playBlob(blob, options)
}

// Google voice through Gemini (desktop only, needs a connected key).
// Returns true when the request was handled (played, or cancelled meanwhile).
async function speakNative(clean: string, lang: Lang, options: SpeakOptions, token: number): Promise<boolean> {
  if (!isDesktop()) return false
  const keys = getUserKeys()
  if (keys.length === 0) return false
  let reply: NativeResult<{ audio: string; mime?: string; rate?: number }> | null = null
  // Google key first, then the backup key, then the device voice.
  for (const key of keys) {
    reply = await invokeNative<{ audio: string; mime?: string; rate?: number }>('tts', {
      body: { text: clean, lang },
      key,
    })
    if (reply && reply.ok && reply.data.audio) break
  }
  if (token !== speakToken) return true
  if (!reply || !reply.ok || !reply.data.audio) return false
  const blob = audioBlobFromReply(reply.data)
  if (!blob) return false
  return playBlob(blob, options)
}

function speakBrowser(clean: string, lang: Lang, options: SpeakOptions) {
  if (!speechSupported()) {
    options.onEnd?.()
    return
  }
  const synth = window.speechSynthesis
  // English mode never gets Roman Urdu spellings; only the bilingual mode needs
  // the respelling for a device voice.
  const spoken = lang === 'bilingual' ? normalizeRoman(clean, lang) : clean
  const utter = new SpeechSynthesisUtterance(spoken)
  const voice = pickVoice(lang)
  if (voice) utter.voice = voice
  utter.lang = voice?.lang || (lang === 'bilingual' ? 'en-IN' : 'en-US')
  utter.rate = 0.97
  utter.pitch = 0.9
  utter.onstart = () => options.onStart?.()
  utter.onend = () => options.onEnd?.()
  utter.onerror = () => options.onEnd?.()
  try {
    synth.speak(utter)
  } catch {
    options.onEnd?.()
  }
}

// Edge is a network service. When it stays silent for this long, a local voice
// takes over so the student is never left waiting.
const EDGE_WAIT_MS = 9000

function withTimeout<T>(task: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([task, new Promise<T>((resolve) => window.setTimeout(() => resolve(fallback), ms))])
}

// Second and third choice on the desktop: Gemini, then the device voice.
function speakFallback(clean: string, lang: Lang, options: SpeakOptions, token: number) {
  if (token !== speakToken) return
  if (getUserKeys().length === 0) {
    speakBrowser(clean, lang, options)
    return
  }
  void speakNative(clean, lang, options, token).then((handled) => {
    if (!handled && token === speakToken) speakBrowser(clean, lang, options)
  })
}

export function speak(text: string, lang: Lang, options: SpeakOptions = {}) {
  const clean = cleanForSpeech(text).slice(0, 800)
  if (!clean) return
  const token = ++speakToken
  stopAudio()
  if (speechSupported()) {
    try {
      window.speechSynthesis.cancel()
    } catch {
      // Nothing to cancel.
    }
  }
  if (isDesktop()) {
    void withTimeout(speakEdge(clean, lang, options, token), EDGE_WAIT_MS, null).then((edge) => {
      if (edge === true || token !== speakToken) return
      // A late Edge answer must not talk over the voice that took over.
      if (edge === null) speakToken += 1
      speakFallback(clean, lang, options, speakToken)
    })
    return
  }
  speakBrowser(clean, lang, options)
}

export function stopSpeaking() {
  speakToken += 1
  stopAudio()
  if (!speechSupported()) return
  try {
    window.speechSynthesis.cancel()
  } catch {
    // Nothing to cancel.
  }
}

// Voice libraries load asynchronously in some browsers; warm them up once.
export function useVoiceWarmup() {
  useEffect(() => {
    if (!speechSupported()) return
    try {
      window.speechSynthesis.getVoices()
      window.speechSynthesis.addEventListener('voiceschanged', () => window.speechSynthesis.getVoices())
    } catch {
      // Ignore voice list errors.
    }
  }, [])
}

// ---------- Desktop recording (WAV for Gemini transcription) ----------

type WavRecorder = { stop: () => Promise<Blob>; cancel: () => void }

function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  let length = 0
  for (const chunk of chunks) length += chunk.length
  const buffer = new ArrayBuffer(44 + length * 2)
  const view = new DataView(buffer)
  const writeText = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i))
  }
  writeText(0, 'RIFF')
  view.setUint32(4, 36 + length * 2, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeText(36, 'data')
  view.setUint32(40, length * 2, true)
  let offset = 44
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, chunk[i]))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

async function startWavRecording(): Promise<WavRecorder> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  })
  const scope = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext
  if (!Ctor) {
    stream.getTracks().forEach((track) => track.stop())
    throw new Error('Audio capture is not available.')
  }
  const ctx = new Ctor()
  const source = ctx.createMediaStreamSource(stream)
  const processor = ctx.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []
  processor.onaudioprocess = (event) => {
    chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)))
  }
  source.connect(processor)
  processor.connect(ctx.destination)
  let closed = false
  const cleanup = () => {
    if (closed) return
    closed = true
    try {
      processor.disconnect()
    } catch {
      // Already disconnected.
    }
    try {
      source.disconnect()
    } catch {
      // Already disconnected.
    }
    stream.getTracks().forEach((track) => track.stop())
    void ctx.close().catch(() => undefined)
  }
  return {
    stop: async () => {
      cleanup()
      return encodeWav(chunks, ctx.sampleRate)
    },
    cancel: cleanup,
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read the recording.'))
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : '')
    }
    reader.readAsDataURL(blob)
  })
}

// ---------- Browser speech recognition ----------

type RecognitionResultLike = { isFinal: boolean; 0: { transcript: string } }
type RecognitionEventLike = { resultIndex: number; results: { length: number; [index: number]: RecognitionResultLike } }
type RecognitionErrorLike = { error?: string }

type RecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((event: RecognitionEventLike) => void) | null
  onerror: ((event: RecognitionErrorLike) => void) | null
  onend: (() => void) | null
}

type RecognitionCtor = new () => RecognitionLike

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const scope = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

function dictationError(code?: string): string {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'Microphone permission is blocked. Allow the mic in your browser and try again.'
  if (code === 'audio-capture') return 'No microphone was found. Check your mic and try again.'
  if (code === 'no-speech') return 'No speech was heard. Tap the mic and speak again.'
  if (code === 'network') return 'Speech recognition needs an internet connection.'
  return 'Voice input stopped. Try the mic again or type your answer.'
}

function micStartError(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Microphone permission is blocked. Allow the mic for Vivex and try again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Check your mic and try again.'
  return 'Could not start the microphone. Try again.'
}

// Tap-to-talk dictation. Final phrases are sent to onFinal so the caller can
// append them to the answer text; the live phrase is exposed as `interim`.
export function useDictation(lang: Lang, onFinal: (text: string) => void) {
  const desktop = useMemo(() => isDesktop(), [])
  const supported = useMemo(() => {
    if (desktop) {
      const scope = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown }
      return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && Boolean(scope.AudioContext ?? scope.webkitAudioContext)
    }
    return Boolean(recognitionCtor())
  }, [desktop])
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState<string | null>(null)
  const recRef = useRef<RecognitionLike | null>(null)
  const recorderRef = useRef<WavRecorder | null>(null)
  const timerRef = useRef<number | null>(null)
  const finalRef = useRef(onFinal)
  finalRef.current = onFinal
  const langRef = useRef(lang)
  langRef.current = lang

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const finishDesktop = useCallback((recorder: WavRecorder) => {
    clearTimer()
    setListening(false)
    setInterim('Transcribing…')
    void recorder
      .stop()
      .then((blob) => blobToBase64(blob))
      .then(async (audio) => {
        const keys = getUserKeys()
        const attempts: string[] = keys.length > 0 ? keys : ['']
        let res: NativeResult<{ text?: string }> | null = null
        for (const key of attempts) {
          res = await invokeNative<{ text?: string }>('transcribe', {
            body: { audio, mime: 'audio/wav', lang: langRef.current },
            key,
          })
          if (res && res.ok) break
        }
        setInterim('')
        if (!res || !res.ok) {
          setError(res && !res.ok ? `Could not transcribe the recording: ${res.error}` : 'Could not transcribe the recording. Try again or type your answer.')
          return
        }
        const text = typeof res.data.text === 'string' ? res.data.text.trim() : ''
        if (text) finalRef.current(text)
        else setError('No speech was heard. Tap the mic and speak again.')
      })
      .catch(() => {
        setInterim('')
        setError('Could not transcribe the recording. Try again or type your answer.')
      })
  }, [])

  const stop = useCallback(() => {
    const recorder = recorderRef.current
    if (recorder) {
      recorderRef.current = null
      finishDesktop(recorder)
      return
    }
    clearTimer()
    try {
      recRef.current?.stop()
    } catch {
      // Already stopped.
    }
    setListening(false)
    setInterim('')
  }, [finishDesktop])

  const stopRef = useRef(stop)
  stopRef.current = stop

  const start = useCallback(() => {
    if (desktop) {
      if (getUserKeys().length === 0) {
        setError('Voice input needs a Gemini API key. Connect your key in the setup guide, or type your answer.')
        return
      }
      setError(null)
      setInterim('')
      void startWavRecording()
        .then((recorder) => {
          recorderRef.current = recorder
          setListening(true)
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null
            stopRef.current()
          }, 60_000)
        })
        .catch((err: unknown) => {
          setListening(false)
          setError(micStartError(err))
        })
      return
    }
    const Ctor = recognitionCtor()
    if (!Ctor) {
      setError('Voice input is not supported in this browser. Chrome, Edge or Safari work best. Type your answer instead.')
      return
    }
    try {
      recRef.current?.abort()
    } catch {
      // Nothing running.
    }
    setError(null)
    const rec = new Ctor()
    // Roman Urdu is written in Latin script, so English-India hears the mixed
    // Urdu/English wording better than a strict English-US model.
    rec.lang = langRef.current === 'bilingual' ? 'en-IN' : 'en-US'
    rec.continuous = false
    rec.interimResults = true
    rec.onresult = (event) => {
      let finalText = ''
      let live = ''
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i]
        if (result.isFinal) finalText += `${result[0].transcript} `
        else live += result[0].transcript
      }
      setInterim(live)
      if (finalText.trim()) finalRef.current(finalText.trim())
    }
    rec.onerror = (event) => {
      setError(dictationError(event.error))
      setListening(false)
      setInterim('')
    }
    rec.onend = () => {
      setListening(false)
      setInterim('')
      recRef.current = null
    }
    recRef.current = rec
    setListening(true)
    try {
      rec.start()
    } catch {
      setListening(false)
      setError('Could not start the microphone. Try again.')
    }
  }, [desktop])

  const toggle = useCallback(() => {
    if (listening) stop()
    else start()
  }, [listening, start, stop])

  const clearError = useCallback(() => setError(null), [])

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      try {
        recRef.current?.abort()
      } catch {
        // Nothing running.
      }
      recorderRef.current?.cancel()
      recorderRef.current = null
    },
    [],
  )

  return { supported, listening, interim, error, toggle, stop, clearError }
}
