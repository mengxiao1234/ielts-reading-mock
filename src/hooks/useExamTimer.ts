import { useCallback, useEffect, useRef, useState } from 'react'

export interface ExamTimer {
  /** Seconds left on the clock. */
  remaining: number
  running: boolean
  /** True once the countdown has reached zero (until reset). */
  expired: boolean
  start: () => void
  pause: () => void
  toggle: () => void
  reset: (seconds?: number) => void
}

/**
 * Countdown timer driven by wall-clock deadlines rather than accumulated
 * ticks, so it stays accurate even if the tab is throttled in the background.
 */
export function useExamTimer(durationSec: number, onExpire?: () => void): ExamTimer {
  const [remaining, setRemaining] = useState(durationSec)
  const [running, setRunning] = useState(false)
  const [expired, setExpired] = useState(false)

  const onExpireRef = useRef(onExpire)
  onExpireRef.current = onExpire

  // Re-arm whenever the exam length changes.
  useEffect(() => {
    setRemaining(durationSec)
    setRunning(false)
    setExpired(false)
  }, [durationSec])

  useEffect(() => {
    if (!running) return
    const deadline = Date.now() + remaining * 1000

    const tick = () => {
      const left = Math.max(0, Math.round((deadline - Date.now()) / 1000))
      setRemaining(left)
      if (left <= 0) {
        setRunning(false)
        setExpired(true)
        onExpireRef.current?.()
      }
    }

    tick()
    const id = window.setInterval(tick, 250)
    return () => window.clearInterval(id)
    // Intentionally depends only on `running`: `remaining` seeds the deadline
    // when the timer starts/resumes and must not restart the interval.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running])

  const start = useCallback(() => {
    setExpired(false)
    // Restarting from an elapsed clock begins a fresh countdown.
    setRemaining((prev) => (prev <= 0 ? durationSec : prev))
    setRunning(true)
  }, [durationSec])

  const pause = useCallback(() => setRunning(false), [])

  const toggle = useCallback(() => {
    setExpired(false)
    setRemaining((prev) => (prev <= 0 ? durationSec : prev))
    setRunning((prev) => !prev)
  }, [durationSec])

  const reset = useCallback(
    (seconds?: number) => {
      setRunning(false)
      setExpired(false)
      setRemaining(seconds ?? durationSec)
    },
    [durationSec],
  )

  return { remaining, running, expired, start, pause, toggle, reset }
}
