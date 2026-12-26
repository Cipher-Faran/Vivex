import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowLeft, Check, ChevronRight, Clock, FileCode2, Gavel, Info, Loader2, Mic, MicOff, Moon, RotateCcw, Send,
  SkipForward, Sun, Volume2, VolumeX, X, Zap,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { AgentOrb } from '../components/AgentOrb'
import { Button } from '../components/Button'
import { CodeView } from '../components/CodeView'
import { LangToggle } from '../components/LangToggle'
import { Logo } from '../components/Logo'
import { SurvivalSheet, formatClock } from '../components/SurvivalSheet'
import { cx } from '../lib/cx'
import type { AnswerResult, VivaSession, Verdict } from '../lib/engine'
import { challengeQuestion, codeContext, gradeQuestion, heatLabel, skippedResult, summarize } from '../lib/engine'
import { LANGUAGES } from '../lib/files'
import type { Lang, ModeId, NotifyFn, Theme } from '../lib/usePrefs'
import { readPref, writePref } from '../lib/usePrefs'
import { speak, stopSpeaking, useDictation, useVoiceWarmup } from '../lib/voice'

const modeTitle: Record<ModeId, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' }

const verdictMeta: Record<Verdict, { label: string; tone: string }> = {
  defended: { label: 'Defended', tone: 'bg-ok/14 text-ok' },
  almost: { label: 'Almost there', tone: 'bg-accent-2/14 text-accent-2' },
  risky: { label: 'Risky', tone: 'bg-accent-3/14 text-accent-3' },
  skipped: { label: 'Skipped', tone: 'bg-tint text-muted' },
  revealed: { label: 'Answer shown', tone: 'bg-tint text-muted' },
}

const modeChip: Record<ModeId, string> = {
  easy: 'bg-ok/12 text-ok',
  medium: 'bg-accent-2/14 text-accent-2',
  hard: 'bg-accent-3/14 text-accent-3',
}

function fileStatus(heat: number | null): { label: string; tone: string } {
  if (heat === null) return { label: 'Review', tone: 'border-line bg-tint text-muted' }
  if (heat >= 70) return { label: 'Mastered', tone: 'border-ok/30 bg-ok/12 text-ok' }
  if (heat >= 40) return { label: 'Shaky', tone: 'border-accent-2/30 bg-accent-2/12 text-accent-2' }
  return { label: 'Vulnerable', tone: 'border-accent-3/30 bg-accent-3/12 text-accent-3' }
}

function metricTone(value: number): string {
  return value >= 70 ? 'text-ok' : value >= 40 ? 'text-accent-2' : 'text-accent-3'
}

type Pane = 'files' | 'code' | 'examiner'

type Props = {
  session: VivaSession
  cloudAvailable: boolean
  lang: Lang
  onLangChange: (lang: Lang) => void
  theme: Theme
  onToggleTheme: () => void
  onExit: () => void
  onRestart: () => void
  notify: NotifyFn
}

export function Session({ session, cloudAvailable, lang, onLangChange, theme, onToggleTheme, onExit, onRestart, notify }: Props) {
  const { project, mode, track, questions } = session
  const total = questions.length
  const [index, setIndex] = useState(0)
  const [results, setResults] = useState<Record<string, AnswerResult>>({})
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [finished, setFinished] = useState(false)
  const [selectedFile, setSelectedFile] = useState(() => questions[0]?.file ?? project.files[0]?.path ?? '')
  const [pane, setPane] = useState<Pane>('examiner')
  const [elapsed, setElapsed] = useState(0)
  const startedAt = useRef(Date.now())
  const [arguing, setArguing] = useState(false)
  const [argument, setArgument] = useState('')
  const [argueBusy, setArgueBusy] = useState(false)
  // Live code twist: on for Medium and Hard, applied to a preview copy only.
  const [twistOn, setTwistOn] = useState(() => readPref<'on' | 'off'>('vivex:twist', ['on', 'off'], 'on') === 'on')
  const [twistShown, setTwistShown] = useState(true)
  const [voiceOn, setVoiceOn] = useState(() => readPref<'on' | 'off'>('vivex:voice', ['on', 'off'], 'on') === 'on')
  const [speaking, setSpeaking] = useState(false)
  const spoken = useRef<Set<string>>(new Set())

  useVoiceWarmup()

  const current = questions[index]
  const currentResult = current ? results[current.id] : undefined
  const viewFile = project.files.find((file) => file.path === selectedFile) ?? project.files[0]
  const twistAllowed = mode !== 'easy'
  const activeTwist = twistAllowed && twistOn && twistShown && current?.twist ? current.twist : undefined

  const appendDictation = useCallback((text: string) => {
    setAnswer((prev) => {
      const base = prev.trimEnd()
      return base ? `${base} ${text}` : text
    })
  }, [])
  const dictation = useDictation(lang, appendDictation)

  useEffect(() => {
    if (finished) return
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [finished])

  useEffect(() => {
    if (!current) return
    setSelectedFile(current.file)
    setAnswer('')
    setArguing(false)
    setArgument('')
    setTwistShown(true)
    dictation.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  // The agent reads each new question aloud in the chosen language.
  useEffect(() => {
    if (finished || !current || !voiceOn || currentResult) return
    // The voice reads the Urdu-script line when the cloud sent one, so every
    // Urdu word is pronounced correctly instead of being spelt out.
    speak(current.tts || current.prompt, lang, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
    })
    return () => {
      stopSpeaking()
      setSpeaking(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, voiceOn, lang, finished])

  // After grading, the agent reads its verdict and note aloud once.
  useEffect(() => {
    if (finished || !current || !currentResult || !voiceOn) return
    if (currentResult.verdict === 'skipped' || currentResult.verdict === 'revealed') return
    if (spoken.current.has(current.id)) return
    spoken.current.add(current.id)
    const verdictLine = currentResult.feedbackTts || currentResult.feedback || `You scored ${currentResult.score} percent.`
    speak(`${verdictLine}`, lang, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, currentResult?.score, currentResult?.verdict, voiceOn, lang, finished])

  useEffect(
    () => () => {
      stopSpeaking()
    },
    [],
  )

  useEffect(() => {
    if (!dictation.error) return
    notify(dictation.error, 'warn')
    dictation.clearError()
  }, [dictation.error, dictation.clearError, notify])

  const summary = useMemo(() => summarize(questions, results), [questions, results])

  const fileHeat = useMemo(() => {
    const out: Record<string, number | null> = {}
    for (const file of summary.files) out[file.file] = file.score
    return out
  }, [summary])

  const fileMarks = useMemo(() => {
    const out: Record<string, Record<number, Verdict>> = {}
    for (const question of questions) {
      const result = results[question.id]
      if (!result) continue
      const marks = out[question.file] ?? (out[question.file] = {})
      marks[question.line] = result.verdict
    }
    return out
  }, [questions, results])

  const selectFile = (path: string) => {
    setSelectedFile(path)
    if (window.matchMedia('(max-width: 1023px)').matches) setPane('code')
  }

  const submit = useCallback(async () => {
    if (!current || currentResult || busy) return
    const text = answer.trim()
    if (!text) return
    stopSpeaking()
    dictation.stop()
    setBusy(true)
    try {
      const result = await gradeQuestion(current, text, { lang, level: mode, code: codeContext(project, current) })
      setResults((prev) => ({ ...prev, [current.id]: result }))
    } catch {
      setResults((prev) => ({ ...prev, [current.id]: { ...skippedResult(current, false), answer: text } }))
      notify('Could not grade that answer. Try again.', 'warn')
    } finally {
      setBusy(false)
    }
  }, [answer, busy, current, currentResult, dictation, lang, notify, project])

  const submitArgument = useCallback(async () => {
    if (!current || !currentResult || argueBusy) return
    const text = argument.trim()
    if (!text) return
    setArgueBusy(true)
    try {
      const outcome = await challengeQuestion(current, currentResult.answer, text, {
        previousScore: currentResult.score,
        lang,
        code: codeContext(project, current),
      })
      if (!outcome) {
        notify('Could not reach the cloud examiner. Your verdict stays the same.', 'warn')
        return
      }
      setResults((prev) => {
        const existing = prev[current.id]
        if (!existing) return prev
        return {
          ...prev,
          [current.id]: {
            ...existing,
            score: outcome.score,
            verdict: outcome.verdict,
            covered: outcome.covered,
            missed: outcome.missed,
            feedback: outcome.feedback,
            gradedBy: 'cloud',
            challenge: { argument: text, ruling: outcome.ruling, note: outcome.note },
          },
        }
      })
      setArguing(false)
      setArgument('')
      if (voiceOn) {
        speak(outcome.feedback, lang, {
          onStart: () => setSpeaking(true),
          onEnd: () => setSpeaking(false),
        })
      }
      notify(
        outcome.ruling === 'adjusted'
          ? 'Verdict adjusted after re-checking your evidence.'
          : 'Verdict upheld. The examiner gave the reason.',
        outcome.ruling === 'adjusted' ? 'success' : 'info',
      )
    } finally {
      setArgueBusy(false)
    }
  }, [argueBusy, argument, current, currentResult, lang, notify, project, voiceOn])

  const reveal = useCallback(() => {
    if (!current || currentResult || busy) return
    stopSpeaking()
    dictation.stop()
    setResults((prev) => ({ ...prev, [current.id]: skippedResult(current, true) }))
  }, [busy, current, currentResult, dictation])

  const next = () => {
    stopSpeaking()
    dictation.stop()
    setSpeaking(false)
    if (index + 1 >= total) setFinished(true)
    else setIndex((value) => value + 1)
  }

  const toggleTwist = () => {
    const nextValue = !twistOn
    setTwistOn(nextValue)
    writePref('vivex:twist', nextValue ? 'on' : 'off')
    if (nextValue) setTwistShown(true)
  }

  const toggleVoice = () => {
    const nextValue = !voiceOn
    setVoiceOn(nextValue)
    writePref('vivex:voice', nextValue ? 'on' : 'off')
    if (!nextValue) {
      stopSpeaking()
      setSpeaking(false)
    }
  }

  const replayQuestion = () => {
    if (!current) return
    speak(current.tts || current.prompt, lang, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
    })
  }

  const tabs: { id: Pane; label: string }[] = [
    { id: 'files', label: 'Heatmap' },
    { id: 'code', label: 'Code' },
    { id: 'examiner', label: 'Examiner' },
  ]

  const metrics = currentResult
    ? [
        { label: 'Code grounding', value: currentResult.metrics?.grounding ?? currentResult.score },
        { label: 'Technical logic', value: currentResult.metrics?.logic ?? currentResult.score },
        { label: 'Edge cases', value: currentResult.metrics?.edgeCases ?? currentResult.score },
        { label: 'Clarity', value: currentResult.metrics?.clarity ?? currentResult.score },
      ]
    : []
  const ringTone = summary.average >= 70 ? 'stroke-ok' : summary.average >= 40 ? 'stroke-accent-2' : 'stroke-accent-3'
  const ringLength = 2 * Math.PI * 18

  return (
    <div
      className={cx(
        'mx-auto flex min-h-[100dvh] w-full max-w-[1560px] flex-col gap-3 px-2 py-2 [overflow-anchor:none] sm:px-4 sm:py-3',
        !finished && 'lg:h-[100dvh] lg:overflow-hidden',
      )}
    >
      <header className="depth relative flex items-center gap-2 rounded-window bg-surface/80 px-2.5 py-2 backdrop-blur-xl sm:gap-3 sm:px-3.5">
        <button
          type="button"
          onClick={onExit}
          title="Back to launchpad"
          aria-label="Back to launchpad"
          className="round depth relative grid size-8 shrink-0 place-items-center rounded-full bg-tint text-muted transition-colors hover:bg-tint-strong hover:text-fg active:scale-95"
        >
          <ArrowLeft className="size-4" />
        </button>
        <Logo className="hidden size-7 shrink-0 drop-shadow-[0_0_12px_rgb(255_94_26/0.45)] sm:block" />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13.5px] font-semibold tracking-tight">{project.name}</span>
            <span className={cx('round shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em]', modeChip[mode])}>
              {modeTitle[mode]}
            </span>
            {track === 'fyp' && (
              <span className="round shrink-0 rounded-full bg-accent/12 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-accent">
                FYP
              </span>
            )}
          </div>
          <div className="hidden text-[10.5px] text-faint sm:block">
            {finished ? 'Survival sheet' : `Question ${index + 1} of ${total} · ${project.insights.fileCount} files`}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          {!finished && (
            <>
              <span className="round hidden items-center gap-1.5 rounded-full bg-tint px-2.5 py-1.5 text-[11px] font-medium text-muted sm:inline-flex">
                <Clock className="size-3.5" /> {formatClock(elapsed)}
              </span>
              <span className="round inline-flex items-center gap-1.5 rounded-full bg-tint px-2.5 py-1.5 text-[11px] font-medium text-fg">
                <span className="tabular-nums">{summary.average}%</span>
                <span className="hidden text-faint sm:inline">score</span>
              </span>
            </>
          )}
          <LangToggle lang={lang} onChange={onLangChange} />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="round depth relative grid size-8 shrink-0 place-items-center rounded-full bg-tint text-muted transition-colors hover:bg-tint-strong hover:text-fg active:scale-95"
          >
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
        </div>
      </header>

      {finished ? (
        <div className="mx-auto w-full max-w-[1200px]">
          <SurvivalSheet
            project={project}
            mode={mode}
            questions={questions}
            results={results}
            seconds={elapsed}
            onRestart={onRestart}
            onExit={onExit}
            notify={notify}
          />
        </div>
      ) : (
        <>
          <div className="round flex gap-1 rounded-full bg-tint p-1 lg:hidden" role="tablist" aria-label="Workspace panes">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={pane === tab.id}
                onClick={() => setPane(tab.id)}
                className={cx(
                  'round flex-1 rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors',
                  pane === tab.id ? 'bg-raised text-fg shadow-sm' : 'text-muted',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[232px_minmax(0,1fr)_420px]">
            {/* Codebase heatmap */}
            <aside
              className={cx(
                'depth relative min-h-0 flex-col rounded-card bg-surface/75 backdrop-blur-xl lg:flex',
                pane === 'files' ? 'flex' : 'hidden',
              )}
            >
              <div className="flex items-center gap-2 border-b border-line px-3.5 py-3">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted">Codebase heatmap</span>
                <span className={cx('round ml-auto rounded-full px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.12em]', modeChip[mode])}>
                  {modeTitle[mode]}
                </span>
              </div>
              <div className="min-h-0 flex-1 overflow-auto p-2">
                <div className="flex flex-col gap-1">
                  {project.files.map((file) => {
                    const active = viewFile?.path === file.path
                    const heat = fileHeat[file.path] ?? null
                    const status = fileStatus(heat)
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => selectFile(file.path)}
                        title={`${file.path} — ${heatLabel(heat)}`}
                        className={cx(
                          'flex w-full items-center gap-2 rounded-[12px] px-2.5 py-2 text-left transition-colors',
                          active ? 'bg-accent/12' : 'hover:bg-tint',
                        )}
                      >
                        <FileCode2
                          className="size-3.5 shrink-0"
                          style={{ color: LANGUAGES[file.language].color }}
                        />
                        <span className={cx('min-w-0 flex-1 truncate text-[11px]', active ? 'font-medium text-fg' : 'text-muted')}>
                          {file.name}
                        </span>
                        <span className={cx('round shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-medium', status.tone)}>
                          {status.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
              <div className="border-t border-line p-3">
                <div className="rounded-card-sm bg-tint/60 p-3">
                  <div className="text-[9.5px] font-semibold uppercase tracking-[0.18em] text-faint">Viva readiness</div>
                  <div className="mt-2 flex items-center gap-3">
                    <div className="relative grid size-11 shrink-0 place-items-center">
                      <svg viewBox="0 0 44 44" className="size-11 -rotate-90">
                        <circle cx="22" cy="22" r="18" fill="none" strokeWidth="4" className="stroke-tint-strong" />
                        <motion.circle
                          cx="22"
                          cy="22"
                          r="18"
                          fill="none"
                          strokeWidth="4"
                          strokeLinecap="round"
                          className={ringTone}
                          strokeDasharray={ringLength}
                          initial={{ strokeDashoffset: ringLength }}
                          animate={{ strokeDashoffset: ringLength * (1 - summary.average / 100) }}
                          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                        />
                      </svg>
                      <span className="absolute text-[11px] font-semibold tabular-nums">{summary.average}%</span>
                    </div>
                    <div className="text-[10.5px] leading-snug text-faint">Average across {total} questions</div>
                  </div>
                  <Button variant="secondary" size="sm" onClick={onExit} className="mt-3 w-full text-[11.5px]">
                    Change Folder / Mode
                  </Button>
                </div>
              </div>
            </aside>

            {/* Code viewer + live twist */}
            <section
              className={cx(
                'depth relative min-h-0 flex-col overflow-hidden rounded-card bg-surface/75 backdrop-blur-xl lg:flex',
                pane === 'code' ? 'flex' : 'hidden',
              )}
            >
              <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
                <FileCode2 className="size-3.5 shrink-0 text-accent" />
                <span className="truncate text-[12px] font-medium text-fg" title={viewFile?.path}>
                  {viewFile?.name}
                  <span className="font-normal text-muted"> · {viewFile ? LANGUAGES[viewFile.language].label : ''}</span>
                </span>
                {twistAllowed && (
                  <label className="round ml-auto flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-medium text-muted">
                    <Zap className="size-3.5 text-accent" />
                    <span className="hidden sm:inline">Live Code Twist</span>
                    <span className="sm:hidden">Twist</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={twistOn}
                      aria-label="Live code twist"
                      onClick={toggleTwist}
                      className={cx(
                        'round relative h-[18px] w-8 shrink-0 rounded-full transition-colors duration-200',
                        twistOn ? 'bg-accent' : 'bg-tint-strong',
                      )}
                    >
                      <motion.span
                        layout
                        transition={{ type: 'spring', stiffness: 520, damping: 34 }}
                        className={cx(
                          'round absolute top-0.5 size-3.5 rounded-full bg-white shadow-[0_2px_6px_rgb(0_0_0/0.35)]',
                          twistOn ? 'left-[16px]' : 'left-0.5',
                        )}
                      />
                    </button>
                  </label>
                )}
              </div>
              <div className="h-[50vh] lg:h-auto lg:min-h-0 lg:flex-1">
                {viewFile && (
                  <CodeView
                    file={viewFile}
                    activeLine={current && viewFile.path === current.file ? current.line : -1}
                    twist={activeTwist && current && viewFile.path === current.file ? activeTwist : undefined}
                    marks={fileMarks[viewFile.path] ?? {}}
                  />
                )}
              </div>

              {twistAllowed && current?.twist && twistOn && (
                <div className="shrink-0 border-t border-line p-3">
                  <div className="rounded-card-sm border border-accent/25 bg-gradient-to-b from-accent/10 to-transparent p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent">
                        <Zap className="size-3.5" />
                      </span>
                      <span className="text-[11.5px] font-semibold tracking-tight">Live Code Twist · patch line {current.twist.line}</span>
                      <span className="ml-auto text-[10px] text-faint">Preview copy only — your file is not edited</span>
                    </div>
                    <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
                      <div
                        title="Original line"
                        className="overflow-x-auto whitespace-pre rounded-[10px] bg-tint px-2.5 py-1.5 font-mono text-[10.5px] text-faint line-through decoration-accent-3/60"
                      >
                        {current.twist.before}
                      </div>
                      <div
                        title="Twisted line"
                        className="overflow-x-auto whitespace-pre rounded-[10px] bg-accent-2/10 px-2.5 py-1.5 font-mono text-[10.5px] text-fg"
                      >
                        {current.twist.after}
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant={twistShown ? 'secondary' : 'primary'}
                        onClick={() => setTwistShown((value) => !value)}
                      >
                        {twistShown ? <RotateCcw /> : <Zap />}
                        {twistShown ? 'Restore original line' : 'Apply twist to preview'}
                      </Button>
                      <span className="text-[10.5px] text-faint">
                        {twistShown ? 'Code view shows the twisted line.' : 'Code view shows your original line.'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Examiner agent */}
            <aside
              className={cx(
                'depth relative min-h-0 flex-col rounded-card bg-surface/75 backdrop-blur-xl lg:flex',
                pane === 'examiner' ? 'flex' : 'hidden',
              )}
            >
              <div className="flex items-start gap-2 border-b border-line px-3.5 py-3">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em]">Examiner interrogation active</div>
                  <div className="mt-0.5 text-[10.5px] text-faint">
                    {lang === 'bilingual' ? 'Mode: Bilingual (Roman Urdu + Eng)' : 'Mode: English'}
                  </div>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  <span className="round rounded-full bg-tint px-2 py-0.5 text-[10.5px] tabular-nums text-muted">
                    Q {index + 1}/{total}
                  </span>
                  <button
                    type="button"
                    onClick={toggleVoice}
                    aria-pressed={voiceOn}
                    aria-label={voiceOn ? 'Turn voice mode off' : 'Turn voice mode on'}
                    title={voiceOn ? 'Voice mode on — the agent reads questions aloud' : 'Voice mode off'}
                    className={cx(
                      'round depth relative grid size-7 shrink-0 place-items-center rounded-full transition-colors active:scale-95',
                      voiceOn ? 'bg-accent/15 text-accent' : 'bg-tint text-faint hover:text-fg',
                    )}
                  >
                    {voiceOn ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-auto p-3.5 [overflow-anchor:none] sm:p-4">
                {!cloudAvailable && (
                  <p className="mb-3 flex items-start gap-2 rounded-[12px] bg-accent-2/10 px-3 py-2 text-[11.5px] leading-relaxed text-accent-2">
                    <Info className="mt-0.5 size-3.5 shrink-0" />
                    Cloud examiner is not connected. These questions and grades come from the local fallback (templates and
                    keyword matching), not the AI.
                  </p>
                )}

                {current && viewFile && (
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={current.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="flex flex-col gap-3"
                    >
                      <div className="flex flex-col items-center gap-1 py-1">
                        <AgentOrb size="md" speaking={speaking} />
                        <button
                          type="button"
                          onClick={replayQuestion}
                          title="Read this question aloud"
                          className="round inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] text-faint transition-colors hover:text-accent"
                        >
                          <Volume2 className="size-3" /> {speaking ? 'Speaking…' : 'Hear it again'}
                        </button>
                      </div>

                      <div className="rounded-card-sm border border-accent/30 bg-accent/[0.07] p-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">
                            Examiner probe · Line {current.line}
                          </span>
                          <button
                            type="button"
                            onClick={() => selectFile(current.file)}
                            className="round ml-auto rounded-full bg-tint px-2 py-0.5 text-[10px] text-muted transition-colors hover:text-fg"
                            title="Show this line in the code pane"
                          >
                            {current.file}:{current.line}
                          </button>
                        </div>
                        <p className="mt-1.5 whitespace-pre-line text-[12.5px] font-medium leading-relaxed">{current.prompt}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="round rounded-full bg-accent/12 px-2 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.1em] text-accent">
                            {current.tag}
                          </span>
                          {twistAllowed && current.twist && (
                            <span className="round rounded-full bg-accent-2/12 px-2 py-0.5 text-[9.5px] font-medium text-accent-2">
                              {twistOn ? (twistShown ? 'Twist applied' : 'Twist paused') : 'Twist off'}
                            </span>
                          )}
                        </div>
                      </div>

                      {!currentResult ? (
                        <div className="rounded-card-sm border border-line bg-surface/70 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-faint">Your defence</span>
                            {dictation.listening && (
                              <span className="flex items-center gap-1.5 text-[10.5px] font-medium text-accent">
                                <span className="round size-1.5 animate-pulse rounded-full bg-accent" /> Listening…
                              </span>
                            )}
                          </div>
                          <textarea
                            value={answer}
                            onChange={(event) => setAnswer(event.target.value)}
                            onKeyDown={(event) => {
                              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') submit()
                            }}
                            rows={4}
                            placeholder={
                              lang === 'bilingual'
                                ? 'Apna jawab likho ya mic se bolo — Roman Urdu ya English.'
                                : 'Type your answer, or tap the mic and speak.'
                            }
                            className="mt-2 w-full resize-y bg-transparent text-[12.5px] leading-relaxed text-fg placeholder:text-faint focus:outline-none"
                          />
                          {dictation.interim && <p className="mt-1 text-[11px] italic text-accent/85">{dictation.interim}</p>}
                          <div className="mt-2 flex items-center gap-2 border-t border-line pt-2.5">
                            <button
                              type="button"
                              onClick={dictation.toggle}
                              disabled={busy || !dictation.supported}
                              aria-pressed={dictation.listening}
                              aria-label={dictation.listening ? 'Stop voice input' : 'Answer by voice'}
                              title={
                                dictation.supported
                                  ? dictation.listening
                                    ? 'Stop listening'
                                    : 'Answer by voice'
                                  : 'Voice input needs Chrome, Edge or Safari — type your answer instead'
                              }
                              className={cx(
                                'round grid size-9 shrink-0 place-items-center rounded-[12px] transition-all active:scale-95 disabled:opacity-40',
                                dictation.listening
                                  ? 'bg-accent text-white shadow-[0_0_0_4px_rgb(255_94_26/0.22)]'
                                  : 'bg-accent/15 text-accent hover:bg-accent/25',
                              )}
                            >
                              {dictation.listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                            </button>
                            <Button onClick={submit} disabled={!answer.trim() || busy} className="flex-1">
                              {busy ? <Loader2 className="animate-spin" /> : <Send />}
                              {busy ? 'Examiner is checking…' : 'Submit answer'}
                            </Button>
                            <Button variant="secondary" size="sm" onClick={reveal} disabled={busy} title="Show the model answer and score 0">
                              <SkipForward /> Skip
                            </Button>
                          </div>
                          <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
                            {dictation.supported
                              ? lang === 'bilingual'
                                ? 'Mic: Roman Urdu ya English mein bol sakte ho. '
                                : 'Mic: speak your answer. '
                              : 'Voice input needs Chrome, Edge or Safari. '}
                            Ctrl / ⌘ + Enter submits. Skip counts as 0.
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="rounded-card-sm bg-tint/80 p-3.5">
                            <div className="flex items-center gap-2">
                              <span className={cx('round rounded-full px-2.5 py-1 text-[10.5px] font-medium', verdictMeta[currentResult.verdict].tone)}>
                                {verdictMeta[currentResult.verdict].label}
                              </span>
                              <span className="ml-auto text-[17px] font-semibold tabular-nums">{currentResult.score}%</span>
                            </div>

                            {currentResult.verdict !== 'skipped' && currentResult.verdict !== 'revealed' && (
                              <div className="mt-3 grid grid-cols-2 gap-1.5">
                                {metrics.map((metric) => (
                                  <span
                                    key={metric.label}
                                    className="round inline-flex items-center gap-1.5 rounded-full bg-surface/70 px-2.5 py-1 text-[10.5px] text-muted"
                                  >
                                    <span className={cx('round size-2 rounded-full border-2 border-current', metricTone(metric.value))} />
                                    <span className="truncate">{metric.label}</span>
                                    <span className={cx('ml-auto font-semibold tabular-nums', metricTone(metric.value))}>{metric.value}%</span>
                                  </span>
                                ))}
                              </div>
                            )}

                            {currentResult.covered.length > 0 && (
                              <ul className="mt-3 flex flex-col gap-1.5">
                                {currentResult.covered.map((label) => (
                                  <li key={label} className="flex items-start gap-1.5 text-[11.5px] text-fg/90">
                                    <Check className="mt-0.5 size-3.5 shrink-0 text-ok" /> {label}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {currentResult.missed.length > 0 && (
                              <ul className="mt-2 flex flex-col gap-1.5">
                                {currentResult.missed.map((label) => (
                                  <li key={label} className="flex items-start gap-1.5 text-[11.5px] text-muted">
                                    <X className="mt-0.5 size-3.5 shrink-0 text-accent-3" /> {label}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {currentResult.feedback && (
                              <p className="mt-3 text-[11.5px] leading-relaxed text-muted">{currentResult.feedback}</p>
                            )}
                            {currentResult.challenge && (
                              <div className="mt-3 rounded-[10px] border border-line bg-surface/50 px-3 py-2.5">
                                <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-faint">Your argument</div>
                                <p className="mt-1 whitespace-pre-line text-[11.5px] leading-relaxed text-muted">
                                  {currentResult.challenge.argument}
                                </p>
                                <div className="mt-2 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-faint">
                                  <Gavel className="size-3" />
                                  {currentResult.challenge.ruling === 'adjusted' ? 'Verdict adjusted' : 'Verdict upheld'}
                                </div>
                                <p className="mt-1 text-[11.5px] leading-relaxed text-fg/90">{currentResult.challenge.note}</p>
                              </div>
                            )}
                          </div>

                          <div className="rounded-card-sm border border-ok/20 bg-ok/8 p-3.5">
                            <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-ok">Model answer</div>
                            <p className="mt-1.5 text-[12px] leading-relaxed text-fg/90">{current.answer}</p>
                          </div>

                          {currentResult.verdict !== 'skipped' && currentResult.verdict !== 'revealed' && (
                            <div className="flex flex-col gap-2">
                              {cloudAvailable ? (
                                !arguing ? (
                                  <Button variant="secondary" size="sm" onClick={() => setArguing(true)} className="self-start">
                                    <Gavel /> Challenge this verdict
                                  </Button>
                                ) : (
                                  <div className="flex flex-col gap-2 rounded-card-sm bg-tint/80 p-3">
                                    <div className="text-[11.5px] font-medium">Argue with evidence</div>
                                    <p className="text-[11px] leading-relaxed text-faint">
                                      Give facts from your code: line numbers, variable values, or the exact point the grader got
                                      wrong. The examiner re-checks the code and keeps the score if your evidence does not hold.
                                    </p>
                                    <textarea
                                      value={argument}
                                      onChange={(event) => setArgument(event.target.value)}
                                      rows={3}
                                      placeholder="Example: Line 14 cannot return null because the check on line 12 exits first."
                                      className="w-full resize-y rounded-control bg-surface px-3 py-2.5 text-[12px] leading-relaxed text-fg placeholder:text-faint focus:outline-none"
                                    />
                                    <div className="flex flex-wrap gap-2">
                                      <Button onClick={submitArgument} disabled={!argument.trim() || argueBusy} className="flex-1">
                                        {argueBusy ? <Loader2 className="animate-spin" /> : <Gavel />}
                                        {argueBusy ? 'Examiner is re-checking…' : 'Submit evidence'}
                                      </Button>
                                      <Button
                                        variant="secondary"
                                        onClick={() => {
                                          setArguing(false)
                                          setArgument('')
                                        }}
                                        disabled={argueBusy}
                                      >
                                        Cancel
                                      </Button>
                                    </div>
                                  </div>
                                )
                              ) : (
                                <p className="text-[10.5px] text-faint">
                                  Challenges need the cloud examiner. Local fallback verdicts cannot be reviewed.
                                </p>
                              )}
                            </div>
                          )}

                          <Button onClick={next}>
                            {index + 1 < total ? 'Next question' : 'Finish & view survival sheet'}
                            <ChevronRight />
                          </Button>
                        </>
                      )}
                    </motion.div>
                  </AnimatePresence>
                )}
              </div>
            </aside>
          </div>
        </>
      )}
    </div>
  )
}
