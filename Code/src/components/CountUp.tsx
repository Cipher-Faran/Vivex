import { animate, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'

// Rolls a number from 0 up to `value` with an ease-out curve.
export function CountUp({ value }: { value: number }) {
  const reduced = useReducedMotion()
  const [display, setDisplay] = useState(reduced ? value : 0)

  useEffect(() => {
    if (reduced) {
      setDisplay(value)
      return
    }
    const controls = animate(0, value, {
      duration: 0.9,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    })
    return () => controls.stop()
  }, [value, reduced])

  return <span className="tabular-nums">{display.toLocaleString('en-US')}</span>
}
