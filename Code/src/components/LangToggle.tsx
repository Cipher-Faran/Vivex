import { motion } from 'motion/react'

import { cx } from '../lib/cx'
import type { Lang } from '../lib/usePrefs'

type Props = {
  lang: Lang
  onChange: (lang: Lang) => void
  className?: string
}

const OPTIONS: { id: Lang; label: string; title: string }[] = [
  { id: 'bilingual', label: 'Bilingual', title: 'English questions; answers in Roman Urdu mixed with English are understood' },
  { id: 'en', label: 'English', title: 'Strict English only' },
]

export function LangToggle({ lang, onChange, className }: Props) {
  return (
    <div
      className={cx('round relative flex h-8 shrink-0 items-center rounded-full bg-tint p-0.5', className)}
      role="group"
      aria-label="Examiner language"
    >
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onChange(option.id)}
          aria-pressed={lang === option.id}
          title={option.title}
          className={cx(
            'round relative h-7 rounded-full px-2 text-[10.5px] font-medium transition-colors duration-200 sm:px-2.5 sm:text-[11px]',
            lang === option.id ? 'text-fg' : 'text-faint hover:text-fg',
          )}
        >
          {lang === option.id && (
            <motion.span
              layoutId="lang-thumb"
              className="absolute inset-0 rounded-full bg-raised shadow-[inset_0_1px_0_rgb(255_255_255/0.08),0_4px_10px_-4px_rgb(0_0_0/0.5)]"
              transition={{ type: 'spring', stiffness: 500, damping: 36 }}
            />
          )}
          <span className="relative z-10">{option.label}</span>
        </button>
      ))}
    </div>
  )
}
