export type PollResult = { active: boolean; ok: boolean }

export type PollOptions = {
  activeMs?: number
  idleMs?: number
  maxBackoffMs?: number
  immediate?: boolean
}

export function nextPollDelay(
  active: boolean,
  errorStreak: number,
  opts: Pick<PollOptions, "activeMs" | "idleMs" | "maxBackoffMs"> = {},
): number {
  const activeMs = opts.activeMs ?? 4_000
  const idleMs = opts.idleMs ?? 30_000
  const maxBackoffMs = opts.maxBackoffMs ?? 60_000
  const base = active ? activeMs : idleMs
  if (errorStreak <= 0) return base
  return Math.min(maxBackoffMs, base * 2 ** Math.min(errorStreak, 10))
}

/**
 * Runs non-overlapping polling that pauses while the tab is hidden, polls slower
 * when idle, and backs off exponentially when requests fail.
 */
export function startAdaptivePoll(run: () => Promise<PollResult>, opts: PollOptions = {}) {
  let stopped = false
  let inFlight = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let errorStreak = 0
  const hidden = () => typeof document !== "undefined" && document.hidden

  const clear = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  const schedule = (delayMs: number) => {
    clear()
    if (stopped || hidden()) return
    timer = setTimeout(() => {
      void tick()
    }, delayMs)
  }

  const tick = async () => {
    if (stopped || inFlight || hidden()) return
    clear()
    inFlight = true
    let result: PollResult = { active: false, ok: false }
    try {
      result = await run()
    } catch {
      result = { active: false, ok: false }
    } finally {
      inFlight = false
    }
    if (stopped) return
    errorStreak = result.ok ? 0 : errorStreak + 1
    schedule(nextPollDelay(result.active, errorStreak, opts))
  }

  const onVisibilityChange = () => {
    if (stopped) return
    if (hidden()) {
      clear()
      return
    }
    errorStreak = 0
    void tick()
  }

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange)
  }

  if (opts.immediate ?? true) {
    schedule(0)
  } else {
    schedule(nextPollDelay(true, 0, opts))
  }

  return {
    stop: () => {
      stopped = true
      clear()
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange)
      }
    },
    wake: (delayMs = opts.activeMs ?? 4_000) => {
      if (stopped || hidden()) return
      errorStreak = 0
      schedule(delayMs)
    },
  }
}
