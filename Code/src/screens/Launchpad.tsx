import { motion } from 'motion/react'
import type { Variants } from 'motion/react'
import {
  ArrowRight, BookOpenCheck, Boxes, Flame, FolderKanban, GraduationCap, KeyRound, Loader2, Lock, Sparkles,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { AgentOrb } from '../components/AgentOrb'
import { Button } from '../components/Button'
import { Dropzone } from '../components/Dropzone'
import { Insights } from '../components/Insights'
import { cx } from '../lib/cx'
import type { Project, RawFile } from '../lib/files'
import { analyzeProject, collectDroppedFiles, readPickedFiles } from '../lib/files'
import type { ModeId, NotifyFn, Track } from '../lib/usePrefs'
import { readPref, writePref } from '../lib/usePrefs'

type ModeDef = {
  id: ModeId
  title: string
  kicker: string
  desc: string
  icon: LucideIcon
  offlineLocked: boolean
}

const MODES: ModeDef[] = [
  {
    id: 'easy',
    title: 'Easy',
    kicker: 'Basics',
    desc: 'Simple questions about small parts of your code: what each part does and why it is needed.',
    icon: BookOpenCheck,
    offlineLocked: false,
  },
  {
    id: 'medium',
    title: 'Medium',
    kicker: 'Harder',
    desc: 'Function flow, complexity and code twists with simple single-line changes.',
    icon: Boxes,
    offlineLocked: false,
  },
  {
    id: 'hard',
    title: 'Hard',
    kicker: 'Tough traps',
    desc: 'Tough edge-case and security traps, plus subtle code twists that break behaviour.',
    icon: Flame,
    offlineLocked: true,
  },
]

type TrackDef = { id: Track; title: string; kicker: string; desc: string; icon: LucideIcon }

const TRACKS: TrackDef[] = [
  {
    id: 'project',
    title: 'Course Project',
    kicker: 'Lab / semester',
    desc: 'Standard pressure at each level.',
    icon: FolderKanban,
  },
  {
    id: 'fyp',
    title: 'FYP',
    kicker: 'Final Year Project',
    desc: 'One notch harder at every level, with panel-style probes and harder twists.',
    icon: GraduationCap,
  },
]

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08, delayChildren: 0.03 } },
}

const item: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } },
}

type Props = {
  online: boolean
  cloudReady: boolean
  cloudChecking: boolean
  notify: NotifyFn
  preparing: boolean
  onStart: (project: Project, mode: ModeId, track: Track) => void
  onOpenGuide: () => void
  onProjectName: (name: string | null) => void
}

export function Launchpad({
  online,
  cloudReady,
  cloudChecking,
  notify,
  preparing,
  onStart,
  onOpenGuide,
  onProjectName,
}: Props) {
  const [mode, setMode] = useState<ModeId>(() => readPref<ModeId>('vivex:mode', ['easy', 'medium', 'hard'], 'easy'))
  const [track, setTrack] = useState<Track>(() => readPref<Track>('vivex:track', ['project', 'fyp'], 'project'))
  const [project, setProject] = useState<Project | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Hard mode needs the cloud; drop back to Medium if the connection is lost.
  useEffect(() => {
    if (!online && mode === 'hard') {
      setMode('medium')
      writePref('vivex:mode', 'medium')
      notify('You went offline. Switched to Medium — it uses the local fallback.', 'info')
    }
  }, [online, mode, notify])

  useEffect(() => {
    onProjectName(project?.name ?? null)
  }, [project, onProjectName])

  const chooseMode = (next: ModeId) => {
    if (next === 'hard' && !online) {
      notify('Hard mode needs an internet connection. Use Easy or Medium offline.', 'warn')
      return
    }
    setMode(next)
    writePref('vivex:mode', next)
  }

  const chooseTrack = (next: Track) => {
    setTrack(next)
    writePref('vivex:track', next)
  }

  const load = useCallback(
    (folderName: string, raws: RawFile[]) => {
      if (raws.length === 0) {
        const message = 'No supported code files found in that folder.'
        setError(message)
        notify(message, 'warn')
        return
      }
      const next = analyzeProject(folderName, raws)
      setProject(next)
      setError(null)
      notify(`Loaded ${next.insights.fileCount} files from ${next.name}.`, 'success')
    },
    [notify],
  )

  const handlePick = useCallback(
    async (picked: File[]) => {
      setBusy(true)
      setError(null)
      try {
        const { folderName, raws } = await readPickedFiles(picked)
        load(folderName, raws)
      } catch {
        setError('Could not read that folder. Please try again.')
        notify('Could not read that folder.', 'warn')
      } finally {
        setBusy(false)
      }
    },
    [load, notify],
  )

  const handleDrop = useCallback(
    async (dt: DataTransfer) => {
      setBusy(true)
      setError(null)
      try {
        const { folderName, raws } = await collectDroppedFiles(dt)
        load(folderName, raws)
      } catch {
        setError('Could not read the dropped folder. Please try again.')
        notify('Could not read the dropped folder.', 'warn')
      } finally {
        setBusy(false)
      }
    },
    [load, notify],
  )

  const handleReset = () => {
    setProject(null)
    setError(null)
  }

  const activeMode = MODES.find((entry) => entry.id === mode) ?? MODES[0]
  const activeTrack = TRACKS.find((entry) => entry.id === track) ?? TRACKS[0]
  const ActiveIcon = activeMode.icon

  const handleStart = () => {
    if (!project || busy || preparing) return
    onStart(project, mode, track)
  }

  const cloudBadge = (entry: ModeDef) => {
    if (!online) {
      return entry.offlineLocked ? (
        <span className="round inline-flex items-center gap-1 rounded-full bg-accent-3/12 px-2 py-1 text-[10px] font-medium text-accent-3">
          <Lock className="size-3" /> Offline locked
        </span>
      ) : (
        <span className="round inline-flex items-center gap-1 rounded-full bg-tint px-2 py-1 text-[10px] font-medium text-muted">
          <span className="round size-1.5 rounded-full bg-accent-2" /> Local fallback
        </span>
      )
    }
    return cloudReady ? (
      <span className="round inline-flex items-center gap-1 rounded-full bg-accent/12 px-2 py-1 text-[10px] font-medium text-accent">
        <Sparkles className="size-3" /> Cloud AI
      </span>
    ) : (
      <span className="round inline-flex items-center gap-1 rounded-full bg-accent-2/12 px-2 py-1 text-[10px] font-medium text-accent-2">
        <KeyRound className="size-3" /> Key needed
      </span>
    )
  }

  return (
    <main className="flex flex-1 flex-col pt-8 sm:pt-12">
      <motion.div variants={container} initial="hidden" animate="show" className="flex flex-col gap-7 sm:gap-9">
        <motion.section variants={item} className="grid items-center gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="max-w-2xl">
            <span className="round depth relative inline-flex items-center gap-1.5 rounded-full bg-tint px-3 py-1.5 text-[10.5px] font-medium uppercase tracking-[0.16em] text-muted">
              <Sparkles className="size-3.5 text-accent" /> AI viva examiner · powered by Gemini + Groq
            </span>
            <h1 className="mt-4 text-balance text-[clamp(2.1rem,4.6vw,3.25rem)] font-semibold leading-[1.05] tracking-[-0.035em]">
              Defend <span className="text-gradient">every line</span> of your code.
            </h1>
            <div className="mt-4 flex flex-col gap-1.5">
              <p className="flex items-center gap-2 text-[13px] font-medium tracking-tight text-accent-2">
                <span className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />
                Your project or FYP, grilled by an AI agent that reads your real code.
              </p>
            </div>
            <p className="mt-4 max-w-[60ch] text-[14px] leading-relaxed text-muted">
              Drop your folder. The Vivex agent asks line-by-line questions about your own code, talks to you in English or
              Roman Urdu, listens to your voice answer, and grades the facts.
            </p>
          </div>
          <div className="relative hidden flex-col items-center gap-3 lg:flex">
            <AgentOrb size="lg" speaking />
            <div className="text-center">
              <div className="text-[11.5px] font-medium text-fg/90">Vivex examiner</div>
              <div className="mt-0.5 text-[10.5px] text-faint">Asks · listens · grades your code</div>
            </div>
          </div>
        </motion.section>

        <motion.section variants={item} className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
          <div className="depth relative rounded-card bg-surface/75 p-4 backdrop-blur-xl sm:p-5">
            <h2 className="text-[14px] font-semibold tracking-tight">What are you defending?</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
              The track sets how hard the questions get. An FYP is a panel defence, so it is tougher.
            </p>
            <div role="radiogroup" aria-label="Project track" className="mt-4 grid gap-2.5">
              {TRACKS.map((entry) => {
                const active = entry.id === track
                const Icon = entry.icon
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => chooseTrack(entry.id)}
                    className={cx(
                      'relative flex items-start gap-3 rounded-card-sm border p-3.5 text-left transition-all duration-300',
                      active
                        ? 'border-accent/55 bg-raised shadow-[0_18px_44px_-26px_rgb(255_94_26/0.9)]'
                        : 'border-line bg-tint/40 hover:border-line-strong hover:bg-tint',
                    )}
                  >
                    <span
                      className={cx(
                        'grid size-9 shrink-0 place-items-center rounded-[12px] transition-all duration-300',
                        active
                          ? 'bg-gradient-to-br from-[#ff8a3d] to-accent text-white shadow-[0_10px_22px_-10px_rgb(255_94_26/0.95)]'
                          : 'bg-tint text-muted',
                      )}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className={cx('text-[13.5px] font-semibold tracking-tight', active ? 'text-fg' : 'text-muted')}>
                          {entry.title}
                        </span>
                        <span className="text-[9.5px] font-medium uppercase tracking-[0.14em] text-faint">{entry.kicker}</span>
                      </span>
                      <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">{entry.desc}</span>
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="mt-3 rounded-[12px] bg-tint px-3 py-2 text-[11px] leading-relaxed text-muted">
              {track === 'fyp'
                ? 'FYP Easy is about as hard as a course-project Medium. FYP Medium and Hard add tougher traps and harder code twists.'
                : 'Easy asks the basics, Medium adds twists and Hard sets traps. Code twists can be previewed on a copy of your file.'}
            </p>
          </div>

          <div className="depth relative rounded-card bg-surface/75 p-4 backdrop-blur-xl sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="difficulty-heading" className="text-[14px] font-semibold tracking-tight">
                  Pressure level
                </h2>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                  The cloud agent reads your code and builds questions for the level you pick.
                </p>
              </div>
              <span className="round hidden items-center gap-1.5 rounded-full bg-tint px-2.5 py-1 text-[10.5px] text-faint sm:inline-flex">
                <Lock className="size-3" /> Hard locks offline
              </span>
            </div>

            <div role="radiogroup" aria-label="Viva difficulty" className="mt-4 grid gap-3 sm:grid-cols-3">
              {MODES.map((entry) => {
                const active = entry.id === mode
                const locked = entry.offlineLocked && !online
                const Icon = entry.icon
                return (
                  <motion.button
                    key={entry.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-disabled={locked}
                    onClick={() => chooseMode(entry.id)}
                    whileHover={{ y: -3 }}
                    whileTap={{ scale: 0.985 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                    className={cx(
                      'relative flex h-full flex-col rounded-card-sm border p-3.5 text-left transition-all duration-300',
                      active
                        ? 'border-accent/55 bg-raised shadow-[0_18px_44px_-26px_rgb(255_94_26/0.9)]'
                        : 'border-line bg-tint/40 hover:border-line-strong hover:bg-tint',
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span
                        className={cx(
                          'grid size-8 place-items-center rounded-[11px] transition-all duration-300',
                          active
                            ? 'bg-gradient-to-br from-[#ff8a3d] to-accent text-white shadow-[0_10px_22px_-10px_rgb(255_94_26/0.95)]'
                            : 'bg-tint text-muted',
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      {cloudBadge(entry)}
                    </span>

                    <span className="mt-2.5 block">
                      <span className="flex items-baseline gap-2">
                        <span className={cx('text-[14px] font-semibold tracking-tight', active ? 'text-fg' : 'text-muted')}>
                          {entry.title}
                        </span>
                        <span className="text-[9.5px] font-medium uppercase tracking-[0.14em] text-faint">{entry.kicker}</span>
                      </span>
                      <span className="mt-1 block text-[11.5px] leading-relaxed text-muted">{entry.desc}</span>
                    </span>
                  </motion.button>
                )
              })}
            </div>
          </div>
        </motion.section>

        <motion.section variants={item} className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
          <Dropzone project={project} busy={busy} error={error} onPick={handlePick} onDrop={handleDrop} onReset={handleReset} />
          <Insights project={project} />
        </motion.section>

        <motion.section
          variants={item}
          className="depth relative flex flex-col gap-4 rounded-card bg-surface/75 p-4 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:px-5"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-accent/12 text-accent">
              <ActiveIcon className="size-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] font-medium">
                {activeMode.title} mode
                {track === 'fyp' && <span className="round rounded-full bg-accent/12 px-2 py-0.5 text-[10px] font-medium text-accent">FYP</span>}
                <span className="text-faint">·</span>
                <span className="text-[12px] font-normal text-muted">
                  {online ? (cloudReady ? 'Cloud agent ready' : 'Connect an API key for AI questions') : 'Offline: local fallback engine'}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[11.5px] text-faint">
                {project
                  ? `${project.name} · 0 of ${project.insights.fileCount} files defended`
                  : `Load a folder to start your ${activeTrack.title} viva`}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:items-end">
            {!cloudReady && online && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="round inline-flex items-center gap-1.5 self-start text-[11.5px] font-medium text-accent-2 underline-offset-2 hover:underline sm:self-end"
              >
                <KeyRound className="size-3.5" />
                {cloudChecking ? 'Checking the cloud examiner…' : 'Connect a free Gemini or Groq API key'}
              </button>
            )}
            <Button size="lg" onClick={handleStart} disabled={!project || busy || preparing} className="w-full sm:w-auto sm:min-w-[250px]">
              {preparing ? 'Vivex is reading your code…' : 'Start Viva Session'}{' '}
              {preparing ? (
                <Loader2 className="animate-spin" />
              ) : (
                <ArrowRight className="transition-transform duration-300 group-hover:translate-x-1" />
              )}
            </Button>
          </div>
        </motion.section>
      </motion.div>
    </main>
  )
}
