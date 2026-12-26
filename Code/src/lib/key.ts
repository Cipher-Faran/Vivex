// The optional AI keys a student pastes in the setup guide. They are stored on
// this device only and sent to our own Worker in a request header; the Worker
// uses them when the server has no key of its own. Gemini (Google AI Studio)
// and Groq keys are both accepted.
//
// Two slots are kept: a Gemini key and a Groq key. The examiner tries the
// Gemini key first and falls back to the Groq key when Google does not answer.
const KEY_STORAGE = 'vivex:key'
const KEY_STORAGE_2 = 'vivex:key:2'

// Google AI Studio creates two key formats: older standard keys ("AIza…") and
// newer authorization keys ("AQ.…"). Groq keys start with "gsk_".
export const KEY_PATTERN = /^(?:AIza[0-9A-Za-z_-]{16,}|AQ\.[0-9A-Za-z_.-]{20,}|gsk_[0-9A-Za-z_-]{20,})$/

export function isGroqKey(key: string): boolean {
  return cleanKey(key).startsWith('gsk_')
}

export function keyProvider(key: string): 'groq' | 'gemini' | null {
  const clean = cleanKey(key)
  if (!KEY_PATTERN.test(clean)) return null
  return clean.startsWith('gsk_') ? 'groq' : 'gemini'
}

export function cleanKey(value: string): string {
  return value
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/\s+/g, '')
}

function readSlot(slot: string): string {
  try {
    return cleanKey(localStorage.getItem(slot) ?? '')
  } catch {
    return ''
  }
}

function writeSlot(slot: string, value: string) {
  try {
    if (value) localStorage.setItem(slot, value)
    else localStorage.removeItem(slot)
  } catch {
    // Ignore blocked storage.
  }
}

// The Gemini key when one is saved, otherwise the Groq key.
export function getUserKey(): string {
  const gemini = readSlot(KEY_STORAGE)
  if (gemini) return gemini
  return readSlot(KEY_STORAGE_2)
}

// Every saved key, Gemini first. Empty strings are dropped.
export function getUserKeys(): string[] {
  const out: string[] = []
  for (const slot of [KEY_STORAGE, KEY_STORAGE_2]) {
    const value = readSlot(slot)
    if (value && !out.includes(value)) out.push(value)
  }
  return out
}

export function hasUserKey(): boolean {
  return getUserKeys().length > 0
}

export function userKeyCount(): number {
  return getUserKeys().length
}

export function isValidKey(key: string): boolean {
  return KEY_PATTERN.test(cleanKey(key))
}

// A key keeps the slot of its provider, so a Gemini key and a Groq key can be
// saved side by side. Pasting a second key of the same provider replaces it.
export function saveUserKey(key: string) {
  const clean = cleanKey(key)
  if (!isValidKey(clean)) return
  if (clean.startsWith('gsk_')) {
    writeSlot(KEY_STORAGE_2, clean)
  } else {
    writeSlot(KEY_STORAGE, clean)
  }
}

export function clearUserKey() {
  writeSlot(KEY_STORAGE, '')
  writeSlot(KEY_STORAGE_2, '')
}
