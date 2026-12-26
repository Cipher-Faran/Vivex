// Bridge for the Windows desktop build (Tauri v2). On the website these calls
// fall back to plain fetch() against the Cloudflare Worker. Inside the desktop
// app the Rust backend runs the same examiner, Gemini voice and key checks, so
// behaviour, prompts and fallbacks stay identical.

type TauriInternals = {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>
}

// ok:false carries the real reason (bad key, quota, network) so the UI can say
// why the cloud did not answer. null means "not running in the desktop app".
export type NativeResult<T> = { ok: true; data: T } | { ok: false; error: string }

export type CloudHealth = { examiner: boolean; server?: boolean }

function internals(): TauriInternals | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { __TAURI_INTERNALS__?: TauriInternals }
  return w.__TAURI_INTERNALS__ ?? null
}

export function isDesktop(): boolean {
  return internals() !== null
}

export async function invokeNative<T>(cmd: string, args?: Record<string, unknown>): Promise<NativeResult<T> | null> {
  const t = internals()
  if (!t) return null
  try {
    return { ok: true, data: await t.invoke<T>(cmd, args) }
  } catch (error) {
    const message =
      typeof error === 'string'
        ? error
        : error instanceof Error
          ? error.message
          : error && typeof error === 'object' && 'message' in error
            ? String((error as { message: unknown }).message)
            : ''
    return { ok: false, error: message || 'Desktop request failed.' }
  }
}

// Ask the backend whether the cloud examiner has a working key. A personal key
// is checked against Google (one free model lookup), not just its format.
export async function cloudHealth(key: string): Promise<CloudHealth | null> {
  const native = await invokeNative<CloudHealth>('health', key ? { key } : {})
  if (native) return native.ok ? native.data : { examiner: false }
  try {
    const res = await fetch('/api/health', {
      headers: { Accept: 'application/json', ...(key ? { 'x-gemini-key': key } : {}) },
    })
    if (!res.ok) return null
    return (await res.json()) as CloudHealth
  } catch {
    return null
  }
}
