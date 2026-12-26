import { AnimatePresence, motion } from 'motion/react'
import { KeyRound, Moon, Sun } from 'lucide-react'

import { cx } from '../lib/cx'
import type { Lang, Theme } from '../lib/usePrefs'
import { LangToggle } from './LangToggle'
import { Logo } from './Logo'

type Props = {
  online: boolean
  cloudReady: boolean
  cloudChecking: boolean
  projectName: string | null
  theme: Theme
  onToggleTheme: () => void
  lang: Lang
  onLangChange: (lang: Lang) => void
  onOpenGuide: () => void
}

export function WindowBar({
  online,
  cloudReady,
  cloudChecking,
  projectName,
  theme,
  onToggleTheme,
  lang,
  onLangChange,
  onOpenGuide,
}: Props) {
  return (
    <header className="depth relative flex items-center gap-3 rounded-window bg-surface/75 px-3 py-2.5 backdrop-blur-xl sm:px-3.5">
      <div className="flex items-center gap-2.5 pl-0.5">
        <Logo className="size-8 shrink-0 drop-shadow-[0_0_14px_rgb(255_94_26/0.45)]" />
        <div className="leading-none">
          <div className="text-[16px] font-semibold tracking-tight">Vivex</div>
          <div className="mt-1 hidden text-[9px] font-medium uppercase tracking-[0.2em] text-faint sm:block">AI Viva Examiner</div>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {projectName && (
          <motion.span
            key={projectName}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -8 }}
            transition={{ duration: 0.22 }}
            title={projectName}
            className="round ml-1 hidden min-w-0 max-w-[260px] items-center gap-1.5 rounded-full bg-tint px-3 py-1.5 text-[11px] font-medium text-muted md:inline-flex"
          >
            <span className="truncate">{projectName}</span>
          </motion.span>
        )}
      </AnimatePresence>

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <CloudPill online={online} cloudReady={cloudReady} cloudChecking={cloudChecking} onOpenGuide={onOpenGuide} />
        <LangToggle lang={lang} onChange={onLangChange} />

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="round depth relative grid size-8 shrink-0 place-items-center rounded-full bg-tint text-muted transition-colors hover:bg-tint-strong hover:text-fg active:scale-95"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={theme}
              initial={{ rotate: -70, opacity: 0, scale: 0.6 }}
              animate={{ rotate: 0, opacity: 1, scale: 1 }}
              exit={{ rotate: 70, opacity: 0, scale: 0.6 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="grid place-items-center"
            >
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </motion.span>
          </AnimatePresence>
        </button>
      </div>
    </header>
  )
}

function CloudPill({
  online,
  cloudReady,
  cloudChecking,
  onOpenGuide,
}: {
  online: boolean
  cloudReady: boolean
  cloudChecking: boolean
  onOpenGuide: () => void
}) {
  if (online && !cloudReady) {
    return (
      <button
        type="button"
        onClick={onOpenGuide}
        title="Connect a free Gemini or Groq API key to switch on the cloud examiner"
        className="round depth relative flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-accent-2/14 px-2.5 text-[11px] font-medium text-accent-2 transition-colors hover:bg-accent-2/22 sm:px-3"
      >
        <KeyRound className="size-3.5" />
        <span className="hidden sm:inline">{cloudChecking ? 'Checking…' : 'API key needed'}</span>
        <span className="sm:hidden">Key</span>
      </button>
    )
  }
  const ready = online && cloudReady
  return (
    <button
      type="button"
      onClick={onOpenGuide}
      title={
        ready
          ? 'Cloud examiner ready. Click to open the setup guide.'
          : 'Offline: Easy and Medium use the local fallback; Hard mode is locked'
      }
      className="round depth relative flex h-8 shrink-0 items-center gap-2 rounded-full bg-tint px-2.5 text-[11px] font-medium sm:px-3"
    >
      <span className="relative flex size-2">
        <span className={cx('absolute inline-flex size-full rounded-full opacity-70', ready ? 'bg-ok animate-ping-soft' : 'bg-accent-2')} />
        <span className={cx('relative inline-flex size-2 rounded-full', ready ? 'bg-ok' : 'bg-accent-2')} />
      </span>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={ready ? 'ready' : 'off'}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18 }}
          className={cx('hidden sm:inline', ready ? 'text-fg' : 'text-accent-2')}
        >
          {ready ? 'Cloud AI ready' : 'Offline'}
        </motion.span>
      </AnimatePresence>
    </button>
  )
}
