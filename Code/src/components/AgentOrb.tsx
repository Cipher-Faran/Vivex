import { motion } from 'motion/react'

import { cx } from '../lib/cx'
import { Logo } from './Logo'

type Size = 'sm' | 'md' | 'lg'

const box: Record<Size, string> = { sm: 'size-16', md: 'size-28', lg: 'size-44' }
const mark: Record<Size, string> = { sm: 'size-9', md: 'size-14', lg: 'size-24' }

// Deterministic wave profile so the motion does not jump between renders.
const WAVE = [8, 14, 22, 12, 30, 18, 36, 24, 16, 28, 12, 20, 10, 26, 14, 32, 18, 22, 12, 9]

type Props = {
  size?: Size
  speaking?: boolean
  className?: string
}

// The Vivex agent: the logo sits at the centre of a glowing ring with a live
// waveform on both sides. It pulses while the agent is speaking.
export function AgentOrb({ size = 'md', speaking = false, className }: Props) {
  return (
    <div className={cx('relative flex w-full items-center justify-center', className)}>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 flex items-center justify-between px-1">
        {WAVE.map((height, index) => (
          <motion.span
            key={index}
            className="w-[3px] rounded-full bg-gradient-to-t from-accent/20 via-accent to-[#ffb45f]"
            initial={{ height: height * 0.45, opacity: 0.35 }}
            animate={
              speaking
                ? { height: [height * 0.35, height, height * 0.5, height * 0.9, height * 0.35], opacity: [0.45, 0.9, 0.55, 0.85, 0.45] }
                : { height: height * 0.45, opacity: 0.35 }
            }
            transition={
              speaking
                ? { duration: 0.9 + (index % 5) * 0.12, repeat: Infinity, ease: 'easeInOut', delay: (index % 4) * 0.08 }
                : { duration: 0.3 }
            }
          />
        ))}
      </div>

      <div className={cx('relative z-10 grid shrink-0 place-items-center', box[size])}>
        <span aria-hidden className="round absolute inset-0 rounded-full bg-accent/25 blur-2xl" />
        <motion.span
          aria-hidden
          className="round absolute inset-[4%] rounded-full border border-accent/40"
          animate={speaking ? { scale: [1, 1.12, 1], opacity: [0.55, 0.12, 0.55] } : { scale: 1, opacity: 0.4 }}
          transition={speaking ? { duration: 1.2, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.3 }}
        />
        <motion.span
          aria-hidden
          className="round absolute inset-[16%] rounded-full border border-accent/30"
          animate={speaking ? { scale: [1, 1.16, 1], opacity: [0.65, 0.1, 0.65] } : { scale: 1, opacity: 0.35 }}
          transition={speaking ? { duration: 1.2, repeat: Infinity, ease: 'easeInOut', delay: 0.22 } : { duration: 0.3 }}
        />
        <span
          aria-hidden
          className="round absolute inset-[12%] rounded-full bg-[radial-gradient(circle_at_35%_25%,#2c1b12,#150e0b_70%)] shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_20px_50px_-18px_rgb(255_94_26/0.95)]"
        />
        <motion.div
          className="relative z-10"
          animate={speaking ? { scale: [1, 1.07, 1] } : { scale: 1 }}
          transition={speaking ? { duration: 0.72, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.3 }}
        >
          <Logo className={cx(mark[size], 'drop-shadow-[0_0_18px_rgb(255_94_26/0.55)]')} />
        </motion.div>
      </div>
    </div>
  )
}
