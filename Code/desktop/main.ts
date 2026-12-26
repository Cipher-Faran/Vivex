// Electron desktop shell for Vivex (Windows .exe).
// Serves the built web app from the app:// protocol and runs the same
// Cloudflare Worker examiner locally, so the Gemini call and the API key
// behaviour match the website. The personal key stays on this device.

import { app, BrowserWindow, protocol, session, shell } from 'electron'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, normalize, extname } from 'node:path'
import worker from '../src/worker/index'

const WEB_ROOT = join(app.getAppPath(), 'web')

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

function contentType(path: string) {
  return MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

function readAsset(pathname: string): Response {
  let clean = '/'
  try {
    clean = decodeURIComponent(pathname)
  } catch {
    // Keep the root path for malformed URLs.
  }
  const safe = normalize(clean).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '')
  let target = join(WEB_ROOT, safe)
  if (safe && existsSync(target) && statSync(target).isFile()) {
    return new Response(readFileSync(target), {
      status: 200,
      headers: { 'content-type': contentType(target) },
    })
  }
  // Single-page application fallback.
  target = join(WEB_ROOT, 'index.html')
  if (existsSync(target)) {
    return new Response(readFileSync(target), {
      status: 200,
      headers: { 'content-type': MIME['.html'] },
    })
  }
  return new Response('App files are missing.', { status: 500 })
}

const env = {
  ASSETS: { fetch: async (request: Request) => readAsset(new URL(request.url).pathname) },
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
}

const APP_ORIGIN = 'app://vivex'

// A standard, secure scheme keeps localStorage (prefs + personal key) and the
// Web Speech APIs working like they do on the website.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

if (!app.requestSingleInstanceLock()) {
  app.quit()
}

let mainWindow: BrowserWindow | null = null

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#0b0908',
    title: 'Vivex — AI Viva Examiner',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })

  mainWindow.setMenuBarVisibility(false)
  mainWindow.once('ready-to-show', () => mainWindow?.show())

  // Open outside links in the user's normal browser instead of a new app window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(APP_ORIGIN)) {
      event.preventDefault()
      if (url.startsWith('https://') || url.startsWith('http://')) void shell.openExternal(url)
    }
  })

  await mainWindow.loadURL(`${APP_ORIGIN}/`)
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app.whenReady().then(async () => {
  // Voice mode needs the microphone; allow media access inside the app only.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media' || permission === 'clipboard-sanitized-write')
  })
  const allowed = new Set(['media', 'clipboard-sanitized-write'])
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission))

  protocol.handle('app', async (request) => {
    const url = new URL(request.url)
    if (url.host !== 'vivex') return new Response('Not found.', { status: 404 })
    try {
      // The worker handles /api/* and falls through to ASSETS for the app files.
      return await worker.fetch(request, env as never)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Request failed.'
      return new Response(JSON.stringify({ error: message }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      })
    }
  })

  await createWindow()
})

app.on('window-all-closed', () => {
  app.quit()
})
