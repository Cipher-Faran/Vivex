import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

import { cx } from '../lib/cx'
import type { Verdict } from '../lib/engine'
import type { LanguageId, SourceFile } from '../lib/files'

const KEYWORDS = new Set(
  (
    'if else for while do return def class function const let var int float double char void long short bool boolean string ' +
    'public private protected static new import from include using fn mut match loop in as and or not true false null none nil ' +
    'this self echo print printf scanf cin cout struct enum switch case break continue try except catch finally with open range ' +
    'len async await yield global pass del raise throw extends implements interface package namespace typedef sizeof ' +
    'select insert update delete create table where values into set order by group having join limit ' +
    'mov add sub mul div inc dec cmp jmp je jne jz jnz jg jl jge jle call ret push pop lea proc endp db dw segment ends assume org int'
  ).split(' '),
)

function splitComment(line: string, markers: string[]): [string, string] {
  let quote: string | null = null
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quote) {
      if (ch === '\\') { i += 1; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue }
    for (const marker of markers) {
      if (line.startsWith(marker, i)) return [line.slice(0, i), line.slice(i)]
    }
  }
  return [line, '']
}

const TOKEN = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g

function highlight(line: string, lang: LanguageId): ReactNode {
  const markers = lang === 'asm' ? [';'] : lang === 'python' ? ['#'] : lang === 'web' ? ['//', '--', '<!--'] : ['//', '/*']
  const [code, comment] = splitComment(line, markers)
  const parts: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  TOKEN.lastIndex = 0
  while ((match = TOKEN.exec(code))) {
    if (match.index > last) parts.push(code.slice(last, match.index))
    const token = match[0]
    const first = token[0]
    let cls = ''
    if (first === '"' || first === "'" || first === '`') cls = 'text-accent-2'
    else if (/^\d/.test(token)) cls = 'text-accent-3'
    else if (KEYWORDS.has(lang === 'web' ? token.toLowerCase() : token)) cls = 'text-accent'
    if (cls) parts.push(<span key={`${match.index}-${token}`} className={cls}>{token}</span>)
    else parts.push(token)
    last = match.index + token.length
  }
  if (last < code.length) parts.push(code.slice(last))
  if (comment) parts.push(<span key="comment" className="text-faint">{comment}</span>)
  return parts
}

const markTone: Record<Verdict, string> = {
  defended: 'bg-ok',
  almost: 'bg-accent-2',
  risky: 'bg-accent-3',
  skipped: 'bg-faint',
  revealed: 'bg-faint',
}

type Props = {
  file: SourceFile
  activeLine: number
  // When a twist is applied, this line is shown as the patched copy in the
  // preview only; the student's real file is never edited.
  twist?: { line: number; before: string; after: string }
  marks: Record<number, Verdict>
}

export function CodeView({ file, activeLine, twist, marks }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef<HTMLDivElement>(null)
  const lines = file.content.split(/\r\n|\r|\n/)

  useEffect(() => {
    const container = scrollRef.current
    const target = activeRef.current
    if (!container || !target) return
    const top = target.offsetTop - container.clientHeight / 2 + target.clientHeight / 2
    container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }, [file.path, activeLine, twist?.after])

  return (
    <div
      ref={scrollRef}
      className="relative h-full overflow-auto py-2 font-mono text-[12px] leading-[1.7] [scrollbar-width:thin]"
    >
      {lines.map((line, index) => {
        const lineNo = index + 1
        const isTwisted = Boolean(twist && twist.line === lineNo)
        const isActive = lineNo === activeLine
        const mark = marks[lineNo]
        const shown = isTwisted ? twist!.after : line
        return (
          <div
            key={lineNo}
            ref={isActive ? activeRef : undefined}
            className={cx(
              'flex min-w-max border-l-2 px-2 sm:px-3',
              isTwisted
                ? 'border-accent-2 bg-accent-2/12'
                : isActive
                  ? 'border-accent bg-accent/12'
                  : 'border-transparent',
            )}
          >
            <span
              className={cx(
                'w-9 shrink-0 select-none pr-3 text-right text-[11px] tabular-nums',
                isTwisted ? 'text-accent-2' : 'text-faint',
              )}
            >
              {lineNo}
            </span>
            <span className="flex w-4 shrink-0 items-center justify-center">
              {mark && <span className={cx('round size-1.5 rounded-full', markTone[mark])} title={mark} />}
            </span>
            <code className="whitespace-pre pr-3 text-fg">{shown.length ? highlight(shown, file.language) : ' '}</code>
            {isTwisted && (
              <span className="round my-auto ml-1 shrink-0 rounded-full bg-accent-2/20 px-1.5 py-0.5 font-sans text-[9px] font-medium uppercase tracking-[0.1em] text-accent-2">
                twisted
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
