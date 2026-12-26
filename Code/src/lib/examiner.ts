// Client helpers for the cloud examiner. The Cloudflare Worker proxies the
// request to Gemini so the API key never reaches the browser. A student can
// also connect a personal key from the setup guide; it is stored on this
// device and sent in a header for the Worker to use. Every call returns null
// when the cloud is unavailable so callers can fall back locally, and the
// reason is kept in cloudError() so the UI can show what went wrong.

import { getUserKeys } from './key'
import { invokeNative, isDesktop } from './native'
import type { Lang, ModeId, Track } from './usePrefs'

export type CloudPlanFile = { path: string; language: string; lines: number; code: string }
export type CloudPlan = { questions: unknown[] }
export type CloudMetrics = { grounding: number; logic: number; edgeCases: number; clarity: number }
export type CloudGrade = {
  score: number
  covered: string[]
  missed: string[]
  feedback: string
  feedbackTts?: string
  metrics: CloudMetrics
}
export type CloudChallenge = {
  ruling: 'upheld' | 'adjusted'
  score: number
  covered: string[]
  missed: string[]
  note: string
  feedback: string
}

let lastError = ''

export function cloudError(): string {
  return lastError
}

// Windows desktop build: the Rust backend makes the cloud call.
async function postNative<T>(body: unknown, key: string): Promise<T | null> {
  const native = await invokeNative<T>('examiner', { body, key })
  if (!native) {
    lastError = 'The desktop examiner is not available.'
    return null
  }
  if (!native.ok) {
    lastError = native.error
    return null
  }
  return native.data
}

async function postWeb<T>(body: unknown, key: string, timeoutMs: number): Promise<T | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch('/api/examiner', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { 'x-gemini-key': key } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!response.ok) {
      let detail = ''
      try {
        const data = (await response.json()) as { error?: unknown }
        if (typeof data?.error === 'string') detail = data.error.trim()
      } catch {
        // No JSON error body.
      }
      lastError = detail || `Cloud examiner returned ${response.status}.`
      return null
    }
    return (await response.json()) as T
  } catch {
    // Offline, timed out, blocked or a bad response: the caller falls back.
    lastError = 'Could not reach the cloud examiner. Check the internet connection.'
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Two keys, in order: Google first, Groq next, then the local fallback. A key
// that does not answer does not end the request; the next key is tried.
async function post<T>(body: unknown, timeoutMs: number): Promise<T | null> {
  lastError = ''
  const keys = getUserKeys()
  const attempts = keys.length > 0 ? keys : ['']
  for (const key of attempts) {
    const reply = isDesktop() ? await postNative<T>(body, key) : await postWeb<T>(body, key, timeoutMs)
    if (reply !== null) return reply
  }
  return null
}

const list = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean).slice(0, 8)
    : []

const message = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

const clamp = (value: unknown, fallback: number): number => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(0, Math.min(100, Math.round(parsed)))
}

export async function planCloud(input: {
  level: ModeId
  lang: Lang
  track: Track
  project: string
  files: CloudPlanFile[]
}): Promise<CloudPlan | null> {
  const reply = await post<{ questions?: unknown }>({ mode: 'plan', ...input }, 75_000)
  if (!reply || !Array.isArray(reply.questions)) return null
  return { questions: reply.questions }
}

export async function gradeCloud(input: {
  question: string
  modelAnswer: string
  studentAnswer: string
  code: string
  lang: Lang
  level: ModeId
}): Promise<CloudGrade | null> {
  const reply = await post<Record<string, unknown>>({ mode: 'grade', ...input }, 30_000)
  if (!reply) return null
  const score = clamp(reply.score, 0)
  const raw = reply.metrics && typeof reply.metrics === 'object' ? (reply.metrics as Record<string, unknown>) : {}
  return {
    score,
    covered: list(reply.covered),
    missed: list(reply.missed),
    feedback: message(reply.feedback),
    feedbackTts: message(reply.feedbackTts),
    metrics: {
      grounding: clamp(raw.grounding, score),
      logic: clamp(raw.logic, score),
      edgeCases: clamp(raw.edgeCases, score),
      clarity: clamp(raw.clarity, score),
    },
  }
}

export async function challengeCloud(input: {
  question: string
  modelAnswer: string
  studentAnswer: string
  argument: string
  previousScore: number
  code: string
  lang: Lang
}): Promise<CloudChallenge | null> {
  const reply = await post<Record<string, unknown>>({ mode: 'challenge', ...input }, 35_000)
  if (!reply) return null
  const ruling: CloudChallenge['ruling'] = reply.ruling === 'adjusted' ? 'adjusted' : 'upheld'
  const score = Number(reply.score)
  const note = message(reply.note)
  return {
    ruling,
    score: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : input.previousScore,
    covered: list(reply.covered),
    missed: list(reply.missed),
    note,
    feedback: message(reply.feedback) || note,
  }
}
