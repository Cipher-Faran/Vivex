import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, AlignLeft, Files, Languages, ShieldAlert } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import type { Project } from '../lib/files'
import { cx } from '../lib/cx'
import { CountUp } from './CountUp'

type Stat = {
  id: string
  icon: LucideIcon
  label: string
  value: number | null
  hint: string
  danger?: boolean
}

function buildStats(project: Project | null): Stat[] {
  const insights = project?.insights
  if (!insights) {
    return [
      { id: 'files', icon: Files, label: 'Source files', value: null, hint: 'Waiting for a folder' },
      { id: 'lines', icon: AlignLeft, label: 'Lines of code', value: null, hint: 'Waiting for a folder' },
      { id: 'langs', icon: Languages, label: 'Languages', value: null, hint: 'Waiting for a folder' },
      { id: 'risks', icon: ShieldAlert, label: 'Risk signals', value: null, hint: 'Waiting for a folder' },
    ]
  }
  return [
    { id: 'files', icon: Files, label: 'Source files', value: insights.fileCount, hint: 'Supported code files' },
    {
      id: 'lines',
      icon: AlignLeft,
      label: 'Lines of code',
      value: insights.totalLines,
      hint: insights.largest ? `Largest: ${insights.largest.name}` : 'No code lines found',
    },
    {
      id: 'langs',
      icon: Languages,
      label: 'Languages',
      value: insights.languages.length,
      hint: insights.languages[0] ? `Top: ${insights.languages[0].label}` : 'None detected',
    },
    {
      id: 'risks',
      icon: ShieldAlert,
      label: 'Risk signals',
      value: insights.risks.length,
      hint: insights.risks.length ? 'Worth a closer look' : 'None in first pass',
      danger: insights.risks.length > 0,
    },
  ]
}

const easeOut = [0.22, 1, 0.36, 1] as [number, number, number, number]

export function Insights({ project }: { project: Project | null }) {
  const stats = buildStats(project)
  const insights = project?.insights

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        {stats.map((stat) => {
          const Icon = stat.icon
          return (
            <motion.div
              key={`${project?.name ?? 'empty'}-${stat.id}-${stat.value ?? 'x'}`}
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              whileHover={{ y: -2 }}
              transition={{ duration: 0.36, ease: easeOut }}
              className="depth relative flex flex-col gap-2.5 rounded-card-sm bg-surface/75 p-3.5 backdrop-blur-xl"
            >
              <span
                className={cx(
                  'grid size-8 place-items-center rounded-[10px]',
                  stat.danger ? 'bg-accent-3/12 text-accent-3' : 'bg-tint text-muted',
                )}
              >
                <Icon className="size-4" />
              </span>
              <div className="text-[26px] font-semibold leading-none tracking-tight">
                {stat.value === null ? (
                  <span className="text-faint/70">—</span>
                ) : (
                  <span className={cx(stat.danger && 'text-accent-3')} key={`${project?.name}-${stat.value}`}>
                    <CountUp value={stat.value} />
                  </span>
                )}
              </div>
              <div>
                <div className="text-[12px] font-medium">{stat.label}</div>
                <div className="mt-0.5 truncate text-[11px] text-faint" title={stat.hint}>
                  {stat.hint}
                </div>
              </div>
            </motion.div>
          )
        })}
      </div>

      <motion.div
        layout
        className="depth relative rounded-card-sm bg-surface/75 p-4 backdrop-blur-xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-[12.5px] font-medium">Language mix</h3>
          {insights && <span className="text-[10.5px] text-faint">by lines</span>}
        </div>
        {insights ? (
          <ul className="mt-3 flex flex-col gap-2.5">
            {insights.languages.slice(0, 5).map((language, index) => (
              <li key={`${project?.name}-${language.id}`}>
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="flex items-center gap-1.5 font-medium text-fg">
                    <span className="round size-1.5 rounded-full" style={{ backgroundColor: language.color }} />
                    {language.label}
                  </span>
                  <span className="text-[10.5px] tabular-nums text-muted">
                    {language.lines.toLocaleString('en-US')} · {Math.round(language.share)}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-tint">
                  <motion.div
                    className="h-full rounded-full"
                    style={{ backgroundColor: language.color }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(language.share, 2)}%` }}
                    transition={{ duration: 0.8, delay: 0.08 * index, ease: easeOut }}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-3" aria-hidden>
            <div className="flex flex-col gap-2.5">
              {[72, 48, 26].map((width) => (
                <div key={width} className="h-1.5 rounded-full bg-tint" style={{ width: `${width}%` }} />
              ))}
            </div>
            <p className="mt-3 text-[11px] text-faint">Drop a folder to see which languages your viva will cover.</p>
          </div>
        )}
      </motion.div>

      <motion.div layout className="depth relative rounded-card-sm bg-surface/75 p-4 backdrop-blur-xl">
        <div className="flex items-center justify-between">
          <h3 className="text-[12.5px] font-medium">Risk signals</h3>
          {insights && (
            <span
              className={cx(
                'round rounded-full px-2 py-0.5 text-[10px] tabular-nums',
                insights.risks.length ? 'bg-accent-3/12 text-accent-3' : 'bg-tint text-muted',
              )}
            >
              {insights.risks.length} flagged
            </span>
          )}
        </div>
        <AnimatePresence mode="wait" initial={false}>
          {insights ? (
            insights.risks.length ? (
              <motion.ul
                key={`${project?.name}-risks`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="mt-3 flex flex-col gap-2"
              >
                {insights.risks.slice(0, 3).map((risk, index) => (
                  <motion.li
                    key={`${risk.file}-${risk.line}-${risk.ruleId}`}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.07 * index }}
                    className="flex items-start gap-2 rounded-[10px] bg-tint px-2.5 py-2"
                  >
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-accent-3" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-medium">{risk.label}</div>
                      <div className="truncate text-[10.5px] text-faint" title={`${risk.file}:${risk.line}`}>
                        {risk.file}:{risk.line}
                      </div>
                    </div>
                  </motion.li>
                ))}
                {insights.risks.length > 3 && (
                  <li className="px-1 text-[10.5px] text-faint">+ {insights.risks.length - 3} more signals</li>
                )}
              </motion.ul>
            ) : (
              <motion.p
                key={`${project?.name}-clean`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="mt-3 text-[11.5px] leading-relaxed text-muted"
              >
                No common risk patterns in the first pass. Deeper traps are built from your logic in Hard mode.
              </motion.p>
            )
          ) : (
            <motion.p
              key="risk-empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="mt-3 text-[11.5px] leading-relaxed text-faint"
            >
              A first pass for raw SQL, unsafe copies, eval calls and unfiltered web input shows up here.
            </motion.p>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  )
}
