import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowRight, Check, ExternalLink, Eye, EyeOff, FolderOpen, KeyRound, Lock, Mic, Pause, Play, RotateCcw, Send, Sparkles, X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { cx } from '../lib/cx'
import { cleanKey, isValidKey } from '../lib/key'
import type { NotifyFn } from '../lib/usePrefs'
import { AgentOrb } from './AgentOrb'
import { Button } from './Button'
import { Logo } from './Logo'

const STUDIO_URL = 'https://aistudio.google.com/apikey'
const GROQ_URL = 'https://console.groq.com/keys'

const KEY_SITES = [
  { url: STUDIO_URL, label: 'Open Google AI Studio' },
  { url: GROQ_URL, label: 'Open Groq Console' },
]

// Web hosts and embedded previews often block a new tab from an <a> link, so
// the button opens the page in code and offers the link to copy when it fails.
function KeySiteLinks() {
  const [blocked, setBlocked] = useState(false)
  const [copied, setCopied] = useState('')

  const open = (url: string) => {
    let win: Window | null = null
    try {
      win = window.open(url, '_blank', 'noopener,noreferrer')
    } catch {
      win = null
    }
    if (!win) setBlocked(true)
  }

  const copy = (url: string) => {
    const done = () => {
      setCopied(url)
      window.setTimeout(() => setCopied(''), 2000)
    }
    try {
      void navigator.clipboard.writeText(url).then(done, () => setBlocked(true))
    } catch {
      setBlocked(true)
    }
  }

  return (
    <div className="mt-3.5">
      <div className="flex flex-wrap items-center gap-2">
        {KEY_SITES.map((site) => (
          <button
            key={site.url}
            type="button"
            onClick={() => open(site.url)}
            className="round inline-flex h-9 items-center gap-1.5 rounded-[12px] bg-tint px-3.5 text-[12px] font-medium text-fg transition-colors hover:bg-tint-strong"
          >
            {site.label} <ExternalLink className="size-3.5" />
          </button>
        ))}
      </div>
      {blocked && (
        <div className="mt-2 flex flex-col gap-1.5 rounded-[10px] bg-tint px-2.5 py-2">
          <p className="text-[10.5px] leading-relaxed text-muted">
            The new tab was blocked. Copy a link and paste it in your browser:
          </p>
          {KEY_SITES.map((site) => (
            <div key={site.url} className="flex items-center gap-2">
              <code className="min-w-0 flex-1 select-all truncate text-[10.5px] text-fg">{site.url}</code>
              <button
                type="button"
                onClick={() => copy(site.url)}
                className="round shrink-0 rounded-md bg-surface-2 px-2 py-1 text-[10px] font-medium text-fg transition-colors hover:bg-tint-strong"
              >
                {copied === site.url ? 'Copied' : 'Copy link'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

type SceneId = 'drop' | 'studio' | 'key' | 'paste' | 'viva'

type Scene = { id: SceneId; seconds: number; eyebrow: string; title: string; sub: string }

const SCENES: Scene[] = [
  {
    id: 'drop',
    seconds: 4.4,
    eyebrow: 'Step 1',
    title: 'Drop your project folder',
    sub: 'A lab project or your FYP. Vivex reads your real code.',
  },
  {
    id: 'studio',
    seconds: 5.0,
    eyebrow: 'Step 2',
    title: 'Open Google AI Studio',
    sub: 'Sign in and open aistudio.google.com/apikey — the key is free.',
  },
  {
    id: 'key',
    seconds: 4.4,
    eyebrow: 'Step 3',
    title: 'Create and copy your key',
    sub: 'Click “Create API key” and copy the full key. It starts with AIza or AQ.',
  },
  {
    id: 'paste',
    seconds: 4.4,
    eyebrow: 'Step 4',
    title: 'Paste it in Vivex',
    sub: 'It stays on your device. The cloud examiner connects right away.'
  },
  {
    id: 'viva',
    seconds: 5.2,
    eyebrow: 'Step 5',
    title: 'Face the viva — by voice or text',
    sub: 'The agent asks about your code and grades the facts.',
  },
]

const TOTAL = SCENES.reduce((sum, scene) => sum + scene.seconds, 0)

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function Dot({ tone }: { tone: 'r' | 'y' | 'g' }) {
  const color = tone === 'r' ? 'bg-[#ff5f57]' : tone === 'y' ? 'bg-[#febc2e]' : 'bg-[#28c840]'
  return <span className={cx('round size-2.5 rounded-full', color)} />
}

function SceneArt({ id }: { id: SceneId }) {
  if (id === 'drop') {
    return (
      <div className="flex flex-col items-center gap-3">
        <div className="flex items-center gap-2 text-white/90">
          <Logo className="size-7" />
          <span className="text-[13px] font-semibold tracking-tight">Vivex</span>
        </div>
        <motion.div
          initial={{ y: 16, opacity: 0, scale: 0.96 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          transition={{ delay: 0.35, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="flex items-center gap-2 rounded-xl border border-accent/45 bg-accent/12 px-3.5 py-2 text-[11.5px] text-white"
        >
          <FolderOpen className="size-4 text-accent" /> CS-302_CyberVault_Project
        </motion.div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {['auth_guard.py', 'buffer_xor.cpp', 'crypto_utils.rs', 'db_connector.py'].map((name, index) => (
            <motion.span
              key={name}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 1.1 + index * 0.22 }}
              className="rounded-lg bg-white/[0.06] px-2 py-1 font-mono text-[10px] text-white/70"
            >
              {name}
            </motion.span>
          ))}
        </div>
      </div>
    )
  }

  if (id === 'studio') {
    return (
      <div className="w-[88%] max-w-[400px] overflow-hidden rounded-xl border border-white/10 bg-[#171310] shadow-[0_24px_60px_-24px_rgb(0_0_0/0.9)]">
        <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2.5">
          <div className="flex gap-1.5">
            <Dot tone="r" />
            <Dot tone="y" />
            <Dot tone="g" />
          </div>
          <div className="ml-1 flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-black/35 px-2.5 py-1 text-[10.5px] text-white/65">
            <Lock className="size-3 shrink-0 text-ok" />
            <span className="truncate">aistudio.google.com/apikey</span>
          </div>
        </div>
        <div className="p-4 text-left">
          <div className="text-[15px] font-semibold text-white">Google AI Studio</div>
          <div className="mt-0.5 text-[11px] text-white/50">API keys for Gemini — free tier</div>
          <div className="mt-3.5 flex items-center gap-2.5">
            <motion.span
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: [1, 1.05, 1], opacity: 1 }}
              transition={{ delay: 0.3, scale: { duration: 1.3, repeat: Infinity }, opacity: { duration: 0.3, delay: 0.3 } }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-[11px] font-medium text-white shadow-[0_10px_24px_-10px_rgb(255_94_26/0.95)]"
            >
              <KeyRound className="size-3.5" /> Create API key
            </motion.span>
            <span className="text-[10.5px] text-white/45">in a new project</span>
          </div>
        </div>
      </div>
    )
  }

  if (id === 'key') {
    return (
      <div className="w-[88%] max-w-[380px] rounded-xl border border-white/10 bg-[#171310] p-4 text-left shadow-[0_24px_60px_-24px_rgb(0_0_0/0.9)]">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-white/70">API key created</span>
          <span className="rounded-full bg-ok/15 px-2 py-0.5 text-[10px] text-ok">Copy this key</span>
        </div>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="mt-3 flex items-center gap-2 rounded-lg bg-black/35 px-3 py-2.5 font-mono text-[11.5px] text-white"
        >
          <KeyRound className="size-3.5 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate">AIza••••••••••••••••••••••••</span>
          <motion.span
            animate={{ scale: [1, 1.06, 1] }}
            transition={{ delay: 1.1, duration: 0.5, repeat: Infinity, repeatDelay: 1.4 }}
            className="rounded-md bg-accent/20 px-2 py-1 text-[10px] font-sans text-accent"
          >
            Copied
          </motion.span>
        </motion.div>
        <p className="mt-2.5 text-[10.5px] leading-relaxed text-white/45">
          Keep the key private. Paste it only into Vivex or your own server.
        </p>
      </div>
    )
  }

  if (id === 'paste') {
    return (
      <div className="w-[88%] max-w-[380px] rounded-xl border border-white/10 bg-[#171310] p-4 text-left shadow-[0_24px_60px_-24px_rgb(0_0_0/0.9)]">
        <div className="flex items-center gap-2 text-[11px] text-white/60">
          <Logo className="size-4" /> Connect AI API key
        </div>
        <motion.div
          initial={{ opacity: 0.4 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3 }}
          className="mt-3 flex items-center gap-2 rounded-lg border border-accent/45 bg-black/35 px-3 py-2.5 font-mono text-[11px] text-white"
        >
          <KeyRound className="size-3.5 shrink-0 text-accent" />
          <motion.span
            initial={{ clipPath: 'inset(0 100% 0 0)' }}
            animate={{ clipPath: 'inset(0 0% 0 0)' }}
            transition={{ delay: 0.4, duration: 1.2, ease: 'easeOut' }}
            className="min-w-0 flex-1 truncate"
          >
            AIzaSy••••••••••••••••••••••
          </motion.span>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.5 }}
          className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-ok/15 px-2.5 py-1 text-[10.5px] font-medium text-ok"
        >
          <Check className="size-3" /> Cloud examiner connected
        </motion.div>
      </div>
    )
  }

  return (
    <div className="flex w-full flex-col items-center gap-2">
      <AgentOrb size="sm" speaking />
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 0.35, duration: 0.45 }}
        className="max-w-[330px] rounded-xl border border-accent/40 bg-accent/10 px-3 py-2 text-[11px] leading-relaxed text-white"
      >
        What does the query on line 7 do, and how would you stop SQL injection?
      </motion.div>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.9 }}
        className="flex w-[86%] max-w-[330px] items-center gap-2 rounded-xl border border-white/10 bg-black/35 px-2 py-1.5"
      >
        <span className="round grid size-7 shrink-0 place-items-center rounded-lg bg-accent text-white">
          <Mic className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[10.5px] text-white/55">Listening… speak in Roman Urdu or English</span>
        <Send className="size-3.5 shrink-0 text-accent" />
      </motion.div>
    </div>
  )
}

function SetupVideo() {
  const [elapsed, setElapsed] = useState(0)
  const [playing, setPlaying] = useState(true)
  // Bumped on every seek so the running timer restarts from the new position.
  const [runId, setRunId] = useState(0)
  const elapsedRef = useRef(0)
  elapsedRef.current = elapsed

  useEffect(() => {
    if (!playing) return
    const startedAt = performance.now() - elapsedRef.current * 1000
    const timer = window.setInterval(() => {
      const next = (performance.now() - startedAt) / 1000
      if (next >= TOTAL) {
        setElapsed(TOTAL)
        setPlaying(false)
      } else {
        setElapsed(next)
      }
    }, 80)
    return () => window.clearInterval(timer)
  }, [playing, runId])

  let acc = 0
  let sceneIndex = SCENES.length - 1
  let sceneProgress = 1
  for (let i = 0; i < SCENES.length; i += 1) {
    const scene = SCENES[i]
    if (elapsed < acc + scene.seconds) {
      sceneIndex = i
      sceneProgress = (elapsed - acc) / scene.seconds
      break
    }
    acc += scene.seconds
  }
  const scene = SCENES[sceneIndex]
  const ended = elapsed >= TOTAL

  const togglePlay = () => {
    if (ended) {
      setElapsed(0)
      setPlaying(true)
      setRunId((value) => value + 1)
      return
    }
    const next = !playing
    setPlaying(next)
    if (next) setRunId((value) => value + 1)
  }

  const replay = () => {
    setElapsed(0)
    setPlaying(true)
    setRunId((value) => value + 1)
  }

  const jumpTo = (index: number) => {
    const start = SCENES.slice(0, index).reduce((sum, item) => sum + item.seconds, 0)
    setElapsed(start)
    setPlaying(true)
    setRunId((value) => value + 1)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative h-[300px] overflow-hidden rounded-[20px] border border-line bg-[#0c0908] sm:h-[330px]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              'radial-gradient(ellipse 60% 55% at 50% 42%, rgb(255 94 26 / 0.16), transparent 70%), radial-gradient(ellipse 40% 40% at 85% 10%, rgb(255 181 71 / 0.1), transparent 70%)',
          }}
        />
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgb(255_255_255/0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.035)_1px,transparent_1px)] bg-[size:34px_34px] [mask-image:radial-gradient(ellipse_75%_70%_at_50%_45%,#000_30%,transparent_100%)]" />

        <div className="absolute inset-0 flex items-center justify-center px-4 pb-20 pt-4">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={scene.id}
              initial={{ opacity: 0, y: 14, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.985 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              className="flex w-full items-center justify-center"
            >
              <SceneArt id={scene.id} />
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0c0908] via-[#0c0908]/85 to-transparent px-4 pb-3.5 pt-10 sm:px-5">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={scene.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24 }}
            >
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.2em] text-accent">{scene.eyebrow}</div>
              <div className="mt-0.5 text-[15px] font-semibold tracking-tight text-white">{scene.title}</div>
              <div className="mt-0.5 text-[11.5px] leading-relaxed text-white/55">{scene.sub}</div>
            </motion.div>
          </AnimatePresence>
        </div>

        {!playing && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label={ended ? 'Replay setup video' : 'Play setup video'}
            className="round depth absolute right-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/65 px-3 py-1.5 text-[11px] font-medium text-white backdrop-blur-md transition-colors hover:bg-black/80"
          >
            {ended ? <RotateCcw className="size-3.5" /> : <Play className="size-3.5" />}
            {ended ? 'Replay' : 'Play'}
          </button>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Pause setup video' : 'Play setup video'}
          className="round depth relative grid size-9 shrink-0 place-items-center rounded-full bg-tint text-fg transition-colors hover:bg-tint-strong active:scale-95"
        >
          {playing ? <Pause className="size-4" /> : <Play className="ml-0.5 size-4" />}
        </button>
        <button
          type="button"
          onClick={replay}
          aria-label="Replay setup video"
          className="round depth relative grid size-9 shrink-0 place-items-center rounded-full bg-tint text-muted transition-colors hover:bg-tint-strong hover:text-fg active:scale-95"
        >
          <RotateCcw className="size-3.5" />
        </button>

        <div className="flex flex-1 items-center gap-1.5" role="group" aria-label="Video steps">
          {SCENES.map((item, index) => {
            const fill = index < sceneIndex ? 1 : index === sceneIndex ? sceneProgress : 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => jumpTo(index)}
                aria-label={`${item.eyebrow}: ${item.title}`}
                title={item.title}
                className="group relative h-4 flex-1"
              >
                <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-tint-strong">
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%` }} />
                </span>
              </button>
            )
          })}
        </div>

        <span className="shrink-0 text-[11px] tabular-nums text-faint">
          {clock(Math.min(elapsed, TOTAL))} / {clock(TOTAL)}
        </span>
      </div>
    </div>
  )
}

type Props = {
  cloudReady: boolean
  checking: boolean
  serverReady: boolean
  userKey: boolean
  cloudError: string | null
  onClose: (dontShowAgain: boolean) => void
  onConnect: (key: string) => void
  onDisconnect: () => void
  onRefresh: () => void
  notify: NotifyFn
}

export function Onboarding({
  cloudReady,
  checking,
  serverReady,
  userKey,
  cloudError,
  onClose,
  onConnect,
  onDisconnect,
  onRefresh,
  notify,
}: Props) {
  const [dontShow, setDontShow] = useState(false)
  const [key, setKey] = useState('')
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = () => onClose(dontShow)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose(dontShow)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dontShow, onClose])

  const connect = () => {
    const cleaned = cleanKey(key)
    if (!isValidKey(cleaned)) {
      setError('That does not look like an API key. Paste a Gemini key (starts with AIza or AQ.) or a Groq key (starts with gsk_).')
      return
    }
    onConnect(cleaned)
    setKey('')
    setError(null)
    notify('API key saved on this device. Checking it with the provider…', 'info')
  }

  const remove = () => {
    onDisconnect()
    notify('API key removed from this device.', 'info')
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-40 overflow-y-auto bg-bg/85 p-3 backdrop-blur-md sm:p-6"
    >
      <div className="flex min-h-full items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.975 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="depth relative w-full max-w-[1020px] rounded-card bg-surface p-4 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-accent/12">
              <Logo className="size-7" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-medium uppercase tracking-[0.18em] text-faint">Vivex setup · 1 minute</div>
              <h2 id="onboarding-title" className="mt-0.5 text-[19px] font-semibold tracking-tight sm:text-[22px]">
                Connect the cloud examiner
              </h2>
              <p className="mt-1 max-w-[64ch] text-[12.5px] leading-relaxed text-muted">
                Vivex uses a free Gemini API key from Google AI Studio (or a Groq API key from console.groq.com) to read your
                code, ask the viva questions and grade your answers. Watch the short walkthrough, then paste your key.
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close setup guide"
              className="round depth relative grid size-8 shrink-0 place-items-center rounded-full bg-tint text-muted transition-colors hover:bg-tint-strong hover:text-fg"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-[1.12fr_0.88fr] lg:gap-6">
            <SetupVideo />

            <div className="flex flex-col gap-3.5">
              <div className="rounded-card-sm border border-line bg-tint/60 p-4">
                <div className="flex items-center gap-2">
                  <span
                    className={cx(
                      'round inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-medium',
                      cloudReady ? 'bg-ok/14 text-ok' : checking ? 'bg-accent/14 text-accent' : 'bg-accent-2/14 text-accent-2',
                    )}
                  >
                    <span className={cx('round size-1.5 rounded-full', cloudReady ? 'bg-ok' : checking ? 'bg-accent animate-pulse' : 'bg-accent-2')} />
                    {cloudReady ? 'Cloud examiner connected' : checking ? 'Checking the key…' : userKey ? 'Key not accepted' : 'API key needed'}
                  </span>
                  {serverReady && <span className="text-[10.5px] text-faint">Server key active</span>}
                </div>

                <ol className="mt-3 flex flex-col gap-2.5">
                  {[
                    {
                      title: 'Open Google AI Studio (or Groq Console)',
                      body: 'Sign in with any Google account. The Gemini API has a free tier. Groq also has a free tier at console.groq.com/keys.',
                    },
                    {
                      title: 'Create an API key and copy it',
                      body: 'Copy the full key. A Gemini key starts with AIza or AQ. A Groq key starts with gsk_.'
                    },
                    {
                      title: 'Paste it below',
                      body: 'Vivex stores it on this device only and sends it with your viva requests.',
                    },
                  ].map((step, index) => (
                    <li key={step.title} className="flex gap-2.5">
                      <span className="round mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[10px] font-semibold text-accent">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium">{step.title}</div>
                        <div className="text-[11px] leading-relaxed text-muted">{step.body}</div>
                      </div>
                    </li>
                  ))}
                </ol>

                <KeySiteLinks />
              </div>

              <div className="rounded-card-sm border border-line bg-tint/60 p-4">
                {userKey && (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cx(
                          'grid size-9 shrink-0 place-items-center rounded-[12px]',
                          cloudReady ? 'bg-ok/14 text-ok' : 'bg-accent-2/14 text-accent-2',
                        )}
                      >
                        {cloudReady ? <Check className="size-4" /> : <KeyRound className="size-4" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-medium">
                          {cloudReady ? 'Personal key connected' : checking ? 'Checking your key with the provider…' : 'Key saved, not accepted'}
                        </div>
                        <div className="text-[11px] text-muted">
                          {cloudReady ? 'Saved on this device only.' : checking ? 'This takes a second.' : 'Saved on this device only. Paste a working key below after removing this one.'}
                        </div>
                      </div>
                      <Button variant="secondary" size="sm" onClick={remove}>
                        Remove key
                      </Button>
                    </div>
                    {!cloudReady && !checking && cloudError && (
                      <p className="text-[11px] leading-relaxed text-accent-3">{cloudError}</p>
                    )}
                    {!cloudReady && !checking && (
                      <Button variant="secondary" size="sm" onClick={onRefresh} className="self-start">
                        Check again
                      </Button>
                    )}
                  </div>
                )}
                <label
                  htmlFor="gemini-key"
                  className={cx('flex items-center gap-1.5 text-[11.5px] font-medium', userKey && 'mt-3.5 border-t border-line pt-3.5')}
                >
                  <KeyRound className="size-3.5 text-accent" />
                  {userKey ? 'Add a backup key (the other provider)' : 'Paste your Gemini or Groq API key'}
                </label>
                    <div className="mt-2 flex items-center gap-2 rounded-control bg-surface-2 px-3 focus-within:ring-2 focus-within:ring-accent/45">
                      <input
                        id="gemini-key"
                        type={visible ? 'text' : 'password'}
                        value={key}
                        onChange={(event) => {
                          setKey(event.target.value)
                          setError(null)
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') connect()
                        }}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="AIza…, AQ.… or gsk_…"
                        className="h-11 min-w-0 flex-1 bg-transparent font-mono text-[12px] text-fg placeholder:text-faint focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setVisible((value) => !value)}
                        aria-label={visible ? 'Hide key' : 'Show key'}
                        className="round grid size-7 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-tint hover:text-fg"
                      >
                        {visible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                      </button>
                    </div>
                    {error && <p className="mt-2 text-[11px] leading-relaxed text-accent-3">{error}</p>}
                    <Button onClick={connect} disabled={!key.trim()} className="mt-2.5 w-full" size="md">
                      <Sparkles /> {userKey ? 'Add backup key' : 'Connect API key'}
                    </Button>
                    <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
                      {userKey
                        ? 'The Gemini key is tried first, then the Groq key. If both do not answer, Vivex uses the local fallback.'
                        : 'No key yet? Skip for now. Vivex still works with a limited local question engine.'}
                    </p>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex cursor-pointer select-none items-center gap-2 text-[11.5px] text-muted">
              <input
                type="checkbox"
                checked={dontShow}
                onChange={(event) => setDontShow(event.target.checked)}
                className="size-4 accent-[#ff5e1a]"
              />
              Don't show this again
            </label>
            <div className="flex items-center gap-2">
              <Button variant={cloudReady ? 'primary' : 'secondary'} size="md" onClick={close}>
                {cloudReady ? 'Continue to Vivex' : 'Skip for now'} {cloudReady && <ArrowRight />}
              </Button>
            </div>
          </div>
        </motion.div>
      </div>
    </motion.div>
  )
}
