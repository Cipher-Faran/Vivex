import { useCallback, useEffect, useRef, useState } from 'react'

import { clearUserKey, getUserKeys, saveUserKey, userKeyCount } from './key'
import { cloudHealth } from './native'

export type Theme = 'dark' | 'light'
export type Lang = 'bilingual' | 'en'
export type ModeId = 'easy' | 'medium' | 'hard'
export type Track = 'project' | 'fyp'
export type ToastKind = 'success' | 'info' | 'warn'
export type Toast = { id: number; message: string; kind: ToastKind }
export type NotifyFn = (message: string, kind?: ToastKind) => void

export function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (raw && (allowed as readonly string[]).includes(raw)) return raw as T
  } catch {
    // Storage can be blocked; fall back to the default.
  }
  return fallback
}

export function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Ignore blocked storage.
  }
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => readPref<Theme>('vivex:theme', ['dark', 'light'], 'dark'))

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    writePref('vivex:theme', theme)
  }, [theme])

  const toggleTheme = useCallback(() => setTheme((current) => (current === 'dark' ? 'light' : 'dark')), [])
  return { theme, toggleTheme }
}

// New students start in Bilingual (Roman Urdu + English). A saved choice wins.
export function useLang() {
  const [lang, setLangState] = useState<Lang>(() => readPref<Lang>('vivex:lang', ['bilingual', 'en'], 'bilingual'))

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    writePref('vivex:lang', next)
  }, [])

  return { lang, setLang }
}

export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))

  useEffect(() => {
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  return online
}

// Cloud examiner readiness. `ready` is true only when a key really works: the
// server has its own key, or the personal key passed a live check with Google.
// A saved key that Google rejects is not shown as connected.
export function useCloudStatus() {
  const [serverReady, setServerReady] = useState(false)
  const [ready, setReady] = useState(false)
  const [checking, setChecking] = useState(true)
  const [userKey, setUserKey] = useState(() => getUserKeys().length > 0)
  const [keyCount, setKeyCount] = useState(() => userKeyCount())
  const [error, setError] = useState<string | null>(null)
  const runId = useRef(0)

  const refresh = useCallback(async () => {
    const id = ++runId.current
    setChecking(true)
    try {
      // Google key first, then the backup key. The first working key wins.
      const keys = getUserKeys()
      let data = null as Awaited<ReturnType<typeof cloudHealth>>
      let server = false
      for (const key of keys.length > 0 ? keys : ['']) {
        data = await cloudHealth(key)
        if (id !== runId.current) return
        if (data?.examiner) {
          server = Boolean(data.server)
          break
        }
      }
      if (!data) {
        setServerReady(false)
        setReady(false)
        setError('Could not check the cloud examiner. Check the internet connection and try again.')
        return
      }
      setServerReady(server)
      setReady(Boolean(data.examiner))
      setError(data.examiner ? null : 'The AI provider did not accept this API key. Check that it is active in your provider console and paste it again.')
    } finally {
      if (id === runId.current) setChecking(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const connect = useCallback(
    (key: string) => {
      saveUserKey(key)
      setUserKey(true)
      setKeyCount(userKeyCount())
      setReady(false)
      setError(null)
      void refresh()
    },
    [refresh],
  )

  const disconnect = useCallback(() => {
    clearUserKey()
    setUserKey(false)
    setKeyCount(0)
    setReady(false)
    setError(null)
    void refresh()
  }, [refresh])

  return { ready, userKey, keyCount, serverReady, checking, error, refresh, connect, disconnect }
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const notify = useCallback<NotifyFn>(
    (message, kind = 'info') => {
      const id = ++nextId.current
      setToasts((current) => [...current.slice(-2), { id, message, kind }])
      window.setTimeout(() => dismiss(id), 3800)
    },
    [dismiss],
  )

  return { toasts, notify, dismiss }
}
