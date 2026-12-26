import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react'
import { AlertTriangle, FolderOpen, RefreshCw, ShieldCheck } from 'lucide-react'
import { useRef, useState } from 'react'

import type { Project } from '../lib/files'
import { LANGUAGES } from '../lib/files'
import { cx } from '../lib/cx'
import { Button } from './Button'

type Props = {
  project: Project | null
  busy: boolean
  error: string | null
  onPick: (files: File[]) => void
  onDrop: (dt: DataTransfer) => void
  onReset: () => void
}

const easeOut = [0.22, 1, 0.36, 1] as [number, number, number, number]

export function Dropzone({ project, busy, error, onPick, onDrop, onReset }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const reduced = useReducedMotion()

  // Small magnetic pull towards the cursor so the dropzone feels physical.
  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const x = useSpring(mx, { stiffness: 220, damping: 24, mass: 0.5 })
  const y = useSpring(my, { stiffness: 220, damping: 24, mass: 0.5 })

  const openPicker = () => {
    if (!busy) inputRef.current?.click()
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || project || busy) return
    const rect = event.currentTarget.getBoundingClientRect()
    mx.set(((event.clientX - rect.left) / rect.width - 0.5) * 14)
    my.set(((event.clientY - rect.top) / rect.height - 0.5) * 14)
  }

  const resetTilt = () => {
    mx.set(0)
    my.set(0)
  }

  const carriesFiles = (event: React.DragEvent) => Array.from(event.dataTransfer.types ?? []).includes('Files')

  return (
    <motion.div
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        dragDepth.current += 1
        setDragging(true)
      }}
      onDragOver={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(event) => {
        if (!carriesFiles(event)) return
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragging(false)
      }}
      onDrop={(event) => {
        if (!carriesFiles(event)) return
        event.preventDefault()
        dragDepth.current = 0
        setDragging(false)
        if (!busy) onDrop(event.dataTransfer)
      }}
      style={{ x, y }}
      className="relative h-full"
    >
      <input
        ref={(el) => {
          inputRef.current = el
          if (el) {
            el.setAttribute('webkitdirectory', '')
            el.setAttribute('directory', '')
          }
        }}
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden
        className="hidden"
        onChange={(event) => {
          const files = event.target.files ? Array.from(event.target.files) : []
          event.target.value = ''
          if (files.length) onPick(files)
        }}
      />

      <div
        className={cx(
          'relative flex h-full min-h-[340px] flex-col overflow-hidden rounded-card bg-surface/75 p-5 backdrop-blur-xl transition-shadow duration-300 sm:p-6',
          dragging
            ? 'depth shadow-[0_0_0_4px_rgb(255_94_26/0.12),0_30px_70px_-30px_rgb(255_94_26/0.6)] [--depth-edge:rgb(255_94_26/0.7)]'
            : 'depth',
        )}
      >
        <span aria-hidden className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full bg-accent/12 blur-3xl" />

        <AnimatePresence mode="wait" initial={false}>
          {busy ? (
            <motion.div
              key="busy"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25, ease: easeOut }}
              className="relative z-10 flex flex-1 flex-col items-center justify-center gap-4 text-center"
            >
              <span className="relative grid size-12 place-items-center">
                <span className="absolute inset-0 rounded-full border-2 border-accent/20" />
                <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-accent" />
                <FolderOpen className="size-5 text-accent" />
              </span>
              <div>
                <div className="text-[15px] font-medium">Reading your codebase…</div>
                <div className="mt-1 text-[12px] text-muted">Mapping files, lines and risky patterns.</div>
              </div>
            </motion.div>
          ) : project ? (
            <motion.div
              key="loaded"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: easeOut }}
              className="relative z-10 flex flex-1 flex-col gap-4"
            >
              <div className="flex flex-wrap items-start gap-3">
                <motion.span
                  initial={{ scale: 0.6, rotate: -12 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 22 }}
                  className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-accent/15 text-accent"
                >
                  <ShieldCheck className="size-5" />
                </motion.span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-medium uppercase tracking-[0.18em] text-faint">Project loaded</div>
                  <div className="truncate text-[18px] font-semibold tracking-tight" title={project.name}>
                    {project.name}
                  </div>
                  <div className="mt-0.5 text-[11.5px] tabular-nums text-muted">
                    {project.insights.fileCount} files · {project.insights.totalLines.toLocaleString('en-US')} lines
                  </div>
                </div>
                <Button variant="secondary" size="sm" onClick={onReset}>
                  <RefreshCw /> Change folder
                </Button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {project.insights.languages.map((language, index) => (
                  <motion.span
                    key={language.id}
                    initial={{ opacity: 0, y: 6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ delay: 0.06 * index, type: 'spring', stiffness: 420, damping: 28 }}
                    className="round inline-flex items-center gap-1.5 rounded-full bg-tint px-2.5 py-1 text-[11px] font-medium text-muted"
                  >
                    <span className="round size-1.5 rounded-full" style={{ backgroundColor: language.color }} />
                    {language.label}
                    <span className="text-[10px] tabular-nums text-faint">{language.files}</span>
                  </motion.span>
                ))}
              </div>

              <div className="mt-2 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-faint">Files to defend</span>
                  <span className="text-[10px] text-faint">by lines</span>
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {[...project.files]
                    .sort((a, b) => b.lines - a.lines)
                    .slice(0, 6)
                    .map((file, index) => (
                      <motion.div
                        key={file.path}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.05 * index, duration: 0.3 }}
                        className="flex min-w-0 items-center gap-2 rounded-[10px] bg-tint px-2.5 py-1.5"
                      >
                        <span
                          className="round size-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: LANGUAGES[file.language].color }}
                        />
                        <span className="truncate text-[10.5px] text-muted" title={file.path}>
                          {file.path}
                        </span>
                        <span className="ml-auto shrink-0 text-[10px] tabular-nums text-faint">{file.lines}</span>
                      </motion.div>
                    ))}
                </div>
                {project.files.length > 6 && (
                  <p className="px-0.5 text-[10px] text-faint">+ {project.files.length - 6} more files</p>
                )}
              </div>

              <p className="mt-auto text-[11.5px] leading-relaxed text-faint">
                Line checks, code twists, risk traps and grading come from the cloud examiner, with a local fallback.
              </p>
            </motion.div>
          ) : (
            <motion.div
              key="empty"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: easeOut }}
              onClick={openPicker}
              className="relative z-10 flex flex-1 cursor-pointer flex-col items-center justify-center gap-4 py-3 text-center"
            >
              <div className="relative grid size-16 place-items-center">
                <span aria-hidden className="absolute inset-1 rounded-full bg-accent/30 animate-ping-soft" />
                <motion.div
                  animate={reduced ? undefined : { y: [0, -6, 0] }}
                  transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
                  className="relative grid size-16 place-items-center rounded-[20px] bg-gradient-to-br from-[#ff8a3d] to-accent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.4),0_20px_44px_-16px_rgb(255_94_26/0.95)]"
                >
                  <FolderOpen className="size-7" />
                </motion.div>
              </div>
              <div>
                <h2 className="text-[19px] font-semibold tracking-tight">Drop your project folder</h2>
                <p className="mx-auto mt-1.5 max-w-[42ch] text-[12.5px] leading-relaxed text-muted">
                  A lab assignment or your FYP. Your code goes to the cloud examiner to build questions and grade answers.
                </p>
              </div>
              <Button
                variant="secondary"
                size="md"
                onClick={(event) => {
                  event.stopPropagation()
                  openPicker()
                }}
              >
                <FolderOpen /> Browse folder
              </Button>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
                <span className="mr-1 text-[10px] font-medium uppercase tracking-[0.16em] text-faint">Reads</span>
                {Object.values(LANGUAGES).map((language) => (
                  <span
                    key={language.id}
                    title={language.full}
                    className="round rounded-full bg-tint px-2.5 py-1 text-[10.5px] text-muted"
                  >
                    {language.label}
                  </span>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {error && !busy && (
            <motion.p
              key={error}
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ type: 'spring', stiffness: 500, damping: 34 }}
              className="relative z-10 mt-4 flex items-start gap-2 rounded-[12px] bg-accent-3/10 px-3 py-2 text-[12px] text-accent-3"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </motion.p>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {dragging && (
            <motion.div
              key="drop-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="absolute inset-0 z-20 grid place-items-center rounded-card bg-bg/85 backdrop-blur-sm"
            >
              <div className="flex flex-col items-center gap-3 text-center">
                <motion.span
                  animate={reduced ? undefined : { y: [0, -6, 0] }}
                  transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
                  className="grid size-14 place-items-center rounded-2xl bg-accent text-white shadow-[0_18px_40px_-14px_rgb(255_94_26/0.9)]"
                >
                  <FolderOpen className="size-6" />
                </motion.span>
                <div className="text-[15px] font-semibold">Release to scan this folder</div>
                <div className="text-[12px] text-muted">Code is sent to the examiner only when you start the session.</div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  )
}
