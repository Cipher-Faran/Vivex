import type { ComponentPropsWithoutRef } from 'react'

import { cx } from '../lib/cx'

type Variant = 'primary' | 'secondary' | 'ghost'
type Size = 'sm' | 'md' | 'lg'

const base =
  'group relative inline-flex shrink-0 select-none items-center justify-center gap-2 overflow-hidden whitespace-nowrap font-medium transition-[background-color,color,transform,box-shadow,filter] duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0'

const variants: Record<Variant, string> = {
  primary:
    'bg-gradient-to-b from-[#ff7a33] to-accent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_14px_34px_-14px_rgb(255_94_26/0.9)] hover:brightness-105 hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.45),0_18px_42px_-12px_rgb(255_94_26/1)]',
  secondary:
    'depth relative bg-tint text-fg hover:bg-tint-strong hover:[--depth-edge:rgb(255_94_26/0.35)]',
  ghost: 'text-muted hover:bg-tint hover:text-fg',
}

// Heights match the controls they sit beside: sm = 36px, md = 44px, lg = 52px.
const sizes: Record<Size, string> = {
  sm: 'h-9 rounded-[12px] px-3.5 text-[12.5px]',
  md: 'h-11 rounded-control px-5 text-[14px]',
  lg: 'h-[52px] rounded-control-lg px-6 text-[15px]',
}

type ButtonProps = ComponentPropsWithoutRef<'button'> & {
  variant?: Variant
  size?: Size
}

export function Button({ variant = 'primary', size = 'md', className, children, ...rest }: ButtonProps) {
  return (
    <button type="button" className={cx(base, variants[variant], sizes[size], className)} {...rest}>
      {variant === 'primary' && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/30 blur-md transition-transform duration-700 ease-out group-hover:translate-x-[520%]"
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  )
}
