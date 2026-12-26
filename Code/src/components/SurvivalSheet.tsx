import { motion } from 'motion/react'
import { ArrowLeft, Check, Copy, Download, RefreshCw, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from './Button'
import { cx } from '../lib/cx'
import type { AnswerResult, Question, Summary, Verdict } from '../lib/engine'
import { heatLabel, summarize } from '../lib/engine'
import type { ModeId } from '../lib/usePrefs'
import type { Project } from '../lib/files'

const modeTitle: Record<ModeId, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' }

const verdictMeta: Record<Verdict, { label: string; tone: string }> = {
  defended: { label: 'Defended', tone: 'bg-ok/14 text-ok' },
  almost: { label: 'Almost', tone: 'bg-accent-2/14 text-accent-2' },
  risky: { label: 'Risky', tone: 'bg-accent-3/14 text-accent-3' },
  skipped: { label: 'Skipped', tone: 'bg-tint text-muted' },
  revealed: { label: 'Answer shown', tone: 'bg-tint text-muted' },
}

export function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function ringTone(score: number): string {
  return score >= 70 ? 'stroke-ok' : score >= 40 ? 'stroke-accent-2' : 'stroke-accent-3'
}

function scoreLabel(score: number): string {
  return score >= 75 ? 'Viva ready' : score >= 50 ? 'Almost there' : 'Needs revision'
}

function buildMarkdown(
  project: Project,
  mode: ModeId,
  questions: Question[],
  results: Record<string, AnswerResult>,
  summary: Summary,
  seconds: number,
): string {
  const lines: string[] = []
  lines.push(`# Vivex survival sheet — ${project.name}`)
  lines.push('')
  lines.push(`- Mode: ${modeTitle[mode]}`)
  lines.push(`- Score: ${summary.average}% (${summary.defended} defended, ${summary.almost} almost, ${summary.risky} risky, ${summary.skipped + questions.filter((q) => results[q.id]?.verdict === 'revealed').length} skipped)`)
  lines.push(`- Time: ${formatClock(seconds)}`)
  lines.push('')
  lines.push('## Files by heat')
  for (const file of summary.files) {
    lines.push(`- ${file.file}: ${file.score ?? 0}% — ${heatLabel(file.score)} (${file.asked} question${file.asked === 1 ? '' : 's'})`)
  }
  if (summary.weak.length) {
    lines.push('')
    lines.push('## Revise these ideas')
    for (const item of summary.weak) lines.push(`- ${item.label} (${item.count}×)`)
  }
  lines.push('')
  lines.push('## Questions')
  questions.forEach((question, index) => {
    const result = results[question.id]
    const meta = verdictMeta[result?.verdict ?? 'risky']
    lines.push('')
    lines.push(`### ${index + 1}. [${meta.label}${result ? ` · ${result.score}%` : ''}] ${question.file}:${question.line}`)
    lines.push('')
    lines.push(question.prompt.replace(/\n+/g, '\n\n'))
    if (result?.answer) {
      lines.push('')
      lines.push(`**Your answer:** ${result.answer.trim()}`)
    }
    if (result?.feedback) {
      lines.push('')
      lines.push(`**Examiner note:** ${result.feedback}`)
    }
    if (result?.challenge) {
      lines.push('')
      lines.push(`**Your argument:** ${result.challenge.argument.trim()}`)
      lines.push('')
      lines.push(
        `**Ruling:** ${result.challenge.ruling === 'adjusted' ? 'Verdict adjusted' : 'Verdict upheld'} — ${result.challenge.note}`,
      )
    }
    lines.push('')
    lines.push(`**Model answer:** ${question.answer}`)
  })
  return lines.join('\n')
}

type Props = {
  project: Project
  mode: ModeId
  questions: Question[]
  results: Record<string, AnswerResult>
  seconds: number
  onRestart: () => void
  onExit: () => void
  notify: (message: string, kind?: 'success' | 'info' | 'warn') => void
}

export function SurvivalSheet({ project, mode, questions, results, seconds, onRestart, onExit, notify }: Props) {
  const [copied, setCopied] = useState(false)
  const summary = summarize(questions, results)
  const markdown = buildMarkdown(project, mode, questions, results, summary, seconds)
  const circumference = 2 * Math.PI * 54

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown)
      setCopied(true)
      notify('Survival sheet copied as Markdown.', 'success')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      notify('Could not copy. Use Download instead.', 'warn')
    }
  }

  const download = () => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `vivex-survival-sheet-${project.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}.md`
    anchor.click()
    URL.revokeObjectURL(url)
    notify('Survival sheet downloaded.', 'success')
  }

  return (
    <motion.main
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-1 flex-col gap-4 pb-4 pt-5"
    >
      <section className="depth relative overflow-hidden rounded-card bg-surface/80 p-5 backdrop-blur-xl sm:p-7">
        <span aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-64 rounded-full bg-accent/14 blur-3xl" />
        <div className="relative z-10 flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="relative grid size-36 shrink-0 place-items-center">
            <svg viewBox="0 0 120 120" className="size-36 -rotate-90">
              <circle cx="60" cy="60" r="54" fill="none" strokeWidth="10" className="stroke-tint-strong" />
              <motion.circle
                cx="60"
                cy="60"
                r="54"
                fill="none"
                strokeWidth="10"
                strokeLinecap="round"
                className={ringTone(summary.average)}
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset: circumference * (1 - summary.average / 100) }}
                transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
              />
            </svg>
            <div className="absolute text-center">
              <div className="text-[32px] font-semibold leading-none tracking-tight tabular-nums">{summary.average}%</div>
              <div className="mt-1 text-[10px] font-medium uppercase tracking-[0.16em] text-faint">Viva score</div>
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <span className="round inline-flex items-center gap-1.5 rounded-full bg-tint px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.16em] text-muted">
              Survival sheet · {modeTitle[mode]} mode
            </span>
            <h1 className="mt-2 text-balance text-[clamp(1.5rem,3.4vw,2.1rem)] font-semibold leading-[1.08] tracking-[-0.03em]">
              {scoreLabel(summary.average)} — here is where <span className="text-gradient">{project.name}</span> stands.
            </h1>
            <div className="mt-3 flex flex-wrap gap-2 text-[11.5px]">
              <span className="round rounded-full bg-ok/14 px-2.5 py-1 font-medium text-ok">{summary.defended} defended</span>
              <span className="round rounded-full bg-accent-2/14 px-2.5 py-1 font-medium text-accent-2">{summary.almost} almost</span>
              <span className="round rounded-full bg-accent-3/14 px-2.5 py-1 font-medium text-accent-3">{summary.risky} risky</span>
              <span className="round rounded-full bg-tint px-2.5 py-1 font-medium text-muted">{summary.total - summary.answered} skipped or shown</span>
              <span className="round rounded-full bg-tint px-2.5 py-1 tabular-nums text-muted">{formatClock(seconds)}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 sm:flex-col">
            <Button onClick={onRestart}>
              <RefreshCw /> Retry this viva
            </Button>
            <Button variant="secondary" onClick={onExit}>
              <ArrowLeft /> Back to launchpad
            </Button>
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.15fr]">
        <section className="depth relative rounded-card bg-surface/75 p-5 backdrop-blur-xl">
          <h2 className="text-[14px] font-semibold tracking-tight">File heatmap</h2>
          <p className="mt-0.5 text-[11.5px] text-muted">Average score on the lines asked from each file.</p>
          <ul className="mt-4 flex flex-col gap-3">
            {summary.files.map((file) => (
              <li key={file.file}>
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="min-w-0 truncate font-medium" title={file.file}>{file.file}</span>
                  <span className="shrink-0 text-[11px] text-muted">{file.score ?? 0}% · {heatLabel(file.score)}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-tint">
                  <motion.div
                    className={cx('h-full rounded-full', (file.score ?? 0) >= 70 ? 'bg-ok' : (file.score ?? 0) >= 40 ? 'bg-accent-2' : 'bg-accent-3')}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(file.score ?? 0, 3)}%` }}
                    transition={{ duration: 0.7, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="depth relative rounded-card bg-surface/75 p-5 backdrop-blur-xl">
          <h2 className="text-[14px] font-semibold tracking-tight">Revise these ideas</h2>
          <p className="mt-0.5 text-[11.5px] text-muted">Concepts the examiner expected but your answers missed.</p>
          {summary.weak.length ? (
            <ul className="mt-4 flex flex-col gap-2">
              {summary.weak.map((item) => (
                <li key={item.label} className="flex items-start gap-2 rounded-[12px] bg-tint px-3 py-2 text-[12px]">
                  <X className="mt-0.5 size-3.5 shrink-0 text-accent-3" />
                  <span className="min-w-0 flex-1">{item.label}</span>
                  <span className="shrink-0 text-[10.5px] tabular-nums text-faint">{item.count}×</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 flex items-center gap-2 rounded-[12px] bg-ok/10 px-3 py-2 text-[12px] text-ok">
              <Check className="size-4 shrink-0" /> No missed concepts. Keep this level up.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={copy}>
              {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy sheet'}
            </Button>
            <Button variant="secondary" size="sm" onClick={download}>
              <Download /> Download .md
            </Button>
          </div>
        </section>
      </div>

      <section className="depth relative rounded-card bg-surface/75 p-5 backdrop-blur-xl">
        <h2 className="text-[14px] font-semibold tracking-tight">Question review</h2>
        <div className="mt-4 flex flex-col gap-3">
          {questions.map((question, index) => {
            const result = results[question.id]
            const meta = verdictMeta[result?.verdict ?? 'risky']
            return (
              <article key={question.id} className="rounded-card-sm bg-tint/70 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-faint">Q{index + 1}</span>
                  <span className={cx('round rounded-full px-2 py-0.5 text-[10.5px] font-medium', meta.tone)}>
                    {meta.label}{result ? ` · ${result.score}%` : ''}
                  </span>
                  <span className="truncate text-[10.5px] text-faint">{question.file}:{question.line}</span>
                </div>
                <p className="mt-2 whitespace-pre-line text-[13px] font-medium leading-relaxed">{question.prompt}</p>
                {result?.answer && (
                  <div className="mt-3 rounded-[10px] bg-tint px-3 py-2 text-[12px]">
                    <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-faint">Your answer</div>
                    <p className="mt-1 whitespace-pre-line text-muted">{result.answer}</p>
                  </div>
                )}
                <div className="mt-3 rounded-[10px] border border-ok/20 bg-ok/8 px-3 py-2 text-[12px] leading-relaxed">
                  <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-ok">Model answer</div>
                  <p className="mt-1 text-fg/90">{question.answer}</p>
                </div>
                {result?.feedback && <p className="mt-2 text-[11.5px] text-muted">Examiner note: {result.feedback}</p>}
                {result?.challenge && (
                  <div className="mt-2 rounded-[10px] bg-tint px-3 py-2 text-[11.5px]">
                    <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-faint">Your argument</div>
                    <p className="mt-1 whitespace-pre-line text-muted">{result.challenge.argument}</p>
                    <p className="mt-1.5 text-fg/90">
                      Ruling: {result.challenge.ruling === 'adjusted' ? 'Verdict adjusted' : 'Verdict upheld'} —{' '}
                      {result.challenge.note}
                    </p>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      </section>
    </motion.main>
  )
}
