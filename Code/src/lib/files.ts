// Preliminary, browser-side project scanning for the Launchpad.
// Phase 2 replaces the risk/regex pass with the Rust AST engine; the shapes
// below stay the same so the UI does not change.

export type LanguageId = 'python' | 'c_cpp' | 'asm' | 'rust' | 'js_ts' | 'java' | 'web'

export type LanguageMeta = { id: LanguageId; label: string; full: string; color: string }

export const LANGUAGES: Record<LanguageId, LanguageMeta> = {
  python: { id: 'python', label: 'Python', full: 'Python', color: '#ffb547' },
  c_cpp: { id: 'c_cpp', label: 'C / C++', full: 'C, C++ and headers', color: '#ff5e1a' },
  asm: { id: 'asm', label: 'Assembly', full: '8086 Assembly / MASM / TASM', color: '#ff4d6d' },
  rust: { id: 'rust', label: 'Rust', full: 'Rust', color: '#ff8a5b' },
  js_ts: { id: 'js_ts', label: 'JS / TS', full: 'JavaScript and TypeScript', color: '#ffd166' },
  java: { id: 'java', label: 'Java', full: 'Java', color: '#f08a24' },
  web: { id: 'web', label: 'Web', full: 'HTML, PHP and SQL', color: '#e8698f' },
}

const EXT_LANGUAGE: Record<string, LanguageId> = {
  py: 'python',
  c: 'c_cpp',
  h: 'c_cpp',
  cpp: 'c_cpp',
  cc: 'c_cpp',
  hpp: 'c_cpp',
  asm: 'asm',
  rs: 'rust',
  js: 'js_ts',
  jsx: 'js_ts',
  ts: 'js_ts',
  tsx: 'js_ts',
  java: 'java',
  html: 'web',
  htm: 'web',
  php: 'web',
  sql: 'web',
}

export const MAX_FILES = 400
const MAX_FILE_CHARS = 160_000
const MAX_FILE_BYTES = 500_000
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'target',
  '.next',
  '.nuxt',
  '.output',
  '.venv',
  'venv',
  'env',
  '__pycache__',
  '.idea',
  '.vscode',
  'coverage',
  '.turbo',
  'vendor',
  'obj',
  'bin',
])

export type RawFile = { path: string; content: string }
export type SourceFile = RawFile & { name: string; language: LanguageId; lines: number }
export type FolderRead = { folderName: string; raws: RawFile[] }

function normalize(path: string) {
  return path.replace(/\\/g, '/').replace(/^\/+/, '')
}

function extensionOf(path: string) {
  const dot = path.lastIndexOf('.')
  return dot === -1 ? '' : path.slice(dot + 1).toLowerCase()
}

export function languageForPath(path: string): LanguageId | null {
  return EXT_LANGUAGE[extensionOf(path)] ?? null
}

function shouldSkip(path: string) {
  const parts = normalize(path).split('/')
  const name = parts[parts.length - 1] ?? ''
  if (!name || name.startsWith('.')) return true
  return parts.slice(0, -1).some((part) => IGNORED_DIRS.has(part) || part.startsWith('.'))
}

function toSourceFile(raw: RawFile): SourceFile | null {
  const path = normalize(raw.path)
  if (shouldSkip(path)) return null
  const language = languageForPath(path)
  if (!language || raw.content.length > MAX_FILE_CHARS) return null
  const linesList = raw.content.split(/\r\n|\r|\n/)
  const lines = raw.content.length === 0 ? 0 : raw.content.endsWith('\n') ? Math.max(1, linesList.length - 1) : linesList.length
  return { path, name: path.slice(path.lastIndexOf('/') + 1), language, content: raw.content, lines }
}

export async function readPickedFiles(files: File[]): Promise<FolderRead> {
  let folderName = ''
  const candidates: { file: File; path: string }[] = []

  for (const file of files) {
    const full = normalize(file.webkitRelativePath || file.name)
    const parts = full.split('/')
    if (parts.length > 1) {
      if (!folderName) folderName = parts[0]
      candidates.push({ file, path: parts.slice(1).join('/') })
    } else {
      candidates.push({ file, path: full })
    }
  }

  const allowed = candidates
    .filter(({ file, path }) => !shouldSkip(path) && languageForPath(path) && file.size <= MAX_FILE_BYTES)
    .slice(0, MAX_FILES)

  const settled = await Promise.all(
    allowed.map(async ({ file, path }) => {
      try {
        return { path, content: await file.text() } satisfies RawFile
      } catch {
        return null
      }
    }),
  )

  const raws = settled.filter((raw): raw is RawFile => raw !== null).sort((a, b) => a.path.localeCompare(b.path))
  return { folderName: folderName || 'project', raws }
}

type WebkitEntry = {
  isFile: boolean
  isDirectory: boolean
  name: string
  file?: (success: (file: File) => void, error?: (error: unknown) => void) => void
  createReader?: () => {
    readEntries: (success: (entries: WebkitEntry[]) => void, error?: (error: unknown) => void) => void
  }
}

async function readDirectory(dir: WebkitEntry): Promise<WebkitEntry[]> {
  const reader = dir.createReader?.()
  if (!reader) return []
  const all: WebkitEntry[] = []
  for (;;) {
    const batch = await new Promise<WebkitEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (batch.length === 0) break
    all.push(...batch)
  }
  return all
}

function readEntryFile(entry: WebkitEntry): Promise<File | null> {
  return new Promise((resolve) => {
    if (!entry.file) {
      resolve(null)
      return
    }
    entry.file(resolve, () => resolve(null))
  })
}

async function addEntry(entry: WebkitEntry, path: string, out: RawFile[]) {
  if (shouldSkip(path) || !languageForPath(path)) return
  const file = await readEntryFile(entry)
  if (!file || file.size > MAX_FILE_BYTES) return
  try {
    const content = await file.text()
    if (content.length <= MAX_FILE_CHARS) out.push({ path, content })
  } catch {
    // Skip unreadable files.
  }
}

async function walkDirectory(dir: WebkitEntry, parent: string, out: RawFile[]) {
  const entries = await readDirectory(dir)
  for (const entry of entries) {
    if (out.length >= MAX_FILES) return
    const path = parent ? `${parent}/${entry.name}` : entry.name
    if (entry.isDirectory) {
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
      await walkDirectory(entry, path, out)
    } else if (entry.isFile) {
      await addEntry(entry, path, out)
    }
  }
}

export async function collectDroppedFiles(dt: DataTransfer): Promise<FolderRead> {
  const out: RawFile[] = []
  let folderName = ''
  const roots: { entry: WebkitEntry | null; file: File | null }[] = []

  // Entries must be captured synchronously, before the first await, because the
  // browser clears DataTransfer items as soon as the drop handler yields.
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== 'file') continue
    const entry = (item as unknown as { webkitGetAsEntry?: () => WebkitEntry | null }).webkitGetAsEntry?.() ?? null
    roots.push({ entry, file: entry ? null : item.getAsFile() })
  }
  if (roots.length === 0) {
    for (const file of Array.from(dt.files ?? [])) roots.push({ entry: null, file })
  }

  for (const root of roots) {
    if (root.entry?.isDirectory) {
      if (!folderName) folderName = root.entry.name
      await walkDirectory(root.entry, '', out)
    } else if (root.entry?.isFile) {
      await addEntry(root.entry, root.entry.name, out)
    } else if (root.file && out.length < MAX_FILES) {
      const path = root.file.name
      if (!shouldSkip(path) && languageForPath(path) && root.file.size <= MAX_FILE_BYTES) {
        try {
          const content = await root.file.text()
          if (content.length <= MAX_FILE_CHARS) out.push({ path, content })
        } catch {
          // Skip unreadable files.
        }
      }
    }
  }

  out.sort((a, b) => a.path.localeCompare(b.path))
  return { folderName: folderName || 'dropped-files', raws: out }
}

export type LanguageStat = { id: LanguageId; label: string; color: string; files: number; lines: number; share: number }
export type RiskFinding = { ruleId: string; label: string; file: string; line: number; snippet: string }
export type ProjectInsights = {
  fileCount: number
  totalLines: number
  languages: LanguageStat[]
  largest: { path: string; name: string; lines: number } | null
  risks: RiskFinding[]
}
export type Project = { name: string; files: SourceFile[]; insights: ProjectInsights }

type RiskRule = { id: string; label: string; langs: LanguageId[]; pattern: RegExp }

const RISK_RULES: RiskRule[] = [
  {
    id: 'sql-concat',
    label: 'Dynamic SQL string',
    langs: ['python', 'js_ts', 'java', 'web'],
    pattern: /\b(?:select|insert|update|delete)\b[^\n;]{0,140}?(?:\+\s*[a-zA-Z_$]|\$\{|\{[a-zA-Z_$]|%s|%\(|\$\w)/gi,
  },
  {
    id: 'unsafe-copy',
    label: 'Unbounded string copy',
    langs: ['c_cpp'],
    pattern: /\b(?:strcpy|strcat|gets|sprintf|vsprintf)\s*\(/g,
  },
  {
    id: 'raw-input',
    label: 'Raw request input',
    langs: ['web'],
    pattern: /\$_(?:GET|POST|REQUEST|COOKIE)\b/g,
  },
  {
    id: 'dynamic-eval',
    label: 'Dynamic eval call',
    langs: ['python', 'js_ts', 'web'],
    pattern: /\beval\s*\(/g,
  },
]

function lineOf(content: string, index: number) {
  let line = 1
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1
  }
  return line
}

function scanRisks(files: SourceFile[]): RiskFinding[] {
  const findings: RiskFinding[] = []
  for (const file of files) {
    const lines = file.content.split(/\r\n|\r|\n/)
    for (const rule of RISK_RULES) {
      if (!rule.langs.includes(file.language)) continue
      const regex = new RegExp(rule.pattern.source, rule.pattern.flags)
      let lastLine = -1
      for (;;) {
        const match = regex.exec(file.content)
        if (!match) break
        if (match[0].length === 0) {
          regex.lastIndex += 1
          continue
        }
        const line = lineOf(file.content, match.index)
        if (line === lastLine) continue
        lastLine = line
        findings.push({
          ruleId: rule.id,
          label: rule.label,
          file: file.path,
          line,
          snippet: (lines[line - 1] ?? '').trim().slice(0, 90),
        })
        if (findings.length >= 60) return findings
      }
    }
  }
  return findings
}

export function analyzeProject(name: string, raws: RawFile[]): Project {
  const files: SourceFile[] = []
  for (const raw of raws) {
    const file = toSourceFile(raw)
    if (file) files.push(file)
  }
  files.sort((a, b) => a.path.localeCompare(b.path))

  const totalLines = files.reduce((sum, file) => sum + file.lines, 0)
  const buckets = new Map<LanguageId, LanguageStat>()
  for (const file of files) {
    const meta = LANGUAGES[file.language]
    const stat = buckets.get(file.language) ?? { id: meta.id, label: meta.label, color: meta.color, files: 0, lines: 0, share: 0 }
    stat.files += 1
    stat.lines += file.lines
    buckets.set(file.language, stat)
  }

  const languages = Array.from(buckets.values())
    .map((stat) => ({ ...stat, share: totalLines > 0 ? (stat.lines / totalLines) * 100 : 0 }))
    .sort((a, b) => b.lines - a.lines)

  let largest: ProjectInsights['largest'] = null
  for (const file of files) {
    if (!largest || file.lines > largest.lines) largest = { path: file.path, name: file.name, lines: file.lines }
  }

  return {
    name,
    files,
    insights: {
      fileCount: files.length,
      totalLines,
      languages,
      largest,
      risks: scanRisks(files),
    },
  }
}
