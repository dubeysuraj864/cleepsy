import { afterEach, describe, expect, it, vi } from "vitest"

import { nextPollDelay, startAdaptivePoll } from "../src/lib/client/poll"

describe("adaptive polling", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("computes active, idle, and backed-off delays with cap", () => {
    expect(nextPollDelay(true, 0)).toBe(4_000)
    expect(nextPollDelay(false, 0)).toBe(30_000)
    expect(nextPollDelay(true, 1)).toBe(8_000)
    expect(nextPollDelay(true, 2)).toBe(16_000)
    expect(nextPollDelay(true, 5)).toBe(60_000)
    expect(nextPollDelay(false, 1)).toBe(60_000)
    expect(nextPollDelay(false, 10, { maxBackoffMs: 120_000 })).toBe(120_000)
  })

  it("pauses when tab is hidden, resumes on visibilitychange, and backs off on errors", async () => {
    vi.useFakeTimers()
    let hidden = false
    const listeners = new Set<() => void>()
    vi.stubGlobal("document", {
      get hidden() {
        return hidden
      },
      addEventListener: (event: string, cb: () => void) => {
        if (event === "visibilitychange") listeners.add(cb)
      },
      removeEventListener: (event: string, cb: () => void) => {
        if (event === "visibilitychange") listeners.delete(cb)
      },
    })

    const results = [
      { active: false, ok: true },
      { active: true, ok: false },
      { active: true, ok: true },
    ]
    const run = vi.fn(async () => results.shift() ?? { active: false, ok: true })
    const poll = startAdaptivePoll(run, { activeMs: 4_000, idleMs: 30_000, maxBackoffMs: 60_000 })

    // Initial run fires on timer 0.
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)

    // Idle wait is 30s; nothing runs at 10s.
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run).toHaveBeenCalledTimes(1)

    // Tab hides before 30s elapses; timer is cleared and nothing runs even after 60s.
    hidden = true
    for (const cb of listeners) cb()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(run).toHaveBeenCalledTimes(1)

    // Tab becomes visible again -> runs immediately (gets ok: false -> 8s backoff).
    hidden = false
    for (const cb of listeners) cb()
    await Promise.resolve()
    await Promise.resolve()
    expect(run).toHaveBeenCalledTimes(2)

    // At 4s, backoff should still be holding.
    await vi.advanceTimersByTimeAsync(4_000)
    expect(run).toHaveBeenCalledTimes(2)

    // At 8s total, next run fires (gets active: true, ok: true -> resets to 4s).
    await vi.advanceTimersByTimeAsync(4_000)
    expect(run).toHaveBeenCalledTimes(3)

    // Cleanup stops all future polls.
    poll.stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(run).toHaveBeenCalledTimes(3)
    expect(listeners.size).toBe(0)
  })
})
