import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, Check, Info } from 'lucide-react'

import type { Toast, ToastKind } from '../lib/usePrefs'

const icons: Record<ToastKind, typeof Check> = { success: Check, info: Info, warn: AlertTriangle }
const tones: Record<ToastKind, string> = { success: 'text-ok', info: 'text-accent', warn: 'text-accent-3' }

export function Toaster({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-4">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const Icon = icons[toast.kind]
          return (
            <motion.button
              key={toast.id}
              type="button"
              layout
              initial={{ opacity: 0, y: 18, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 480, damping: 34 }}
              onClick={() => onDismiss(toast.id)}
              className="round depth relative pointer-events-auto flex max-w-[92vw] items-center gap-2.5 rounded-full bg-surface/95 py-2.5 pl-3.5 pr-4 text-[12.5px] font-medium text-fg shadow-[var(--vf-shadow)] backdrop-blur-xl sm:max-w-[460px]"
            >
              <Icon className={`size-4 shrink-0 ${tones[toast.kind]}`} />
              <span className="text-left">{toast.message}</span>
            </motion.button>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
