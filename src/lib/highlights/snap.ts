import { round3 } from "../num"
import type { Segment } from "./types"

export type SnapResult = {
  start: number
  end: number
  snapped: boolean
}

export function snapRange(
  start: number,
  end: number,
  segments: Segment[],
  minDur: number,
  maxDur: number,
): SnapResult {
  const min = Math.max(1, minDur)
  const max = Math.max(min, maxDur)
  if (segments.length === 0) {
    const snappedStart = Math.max(0, start)
    let snappedEnd = Math.max(snappedStart + 0.2, end)
    if (snappedEnd - snappedStart > max) snappedEnd = snappedStart + max
    if (snappedEnd - snappedStart < min) snappedEnd = snappedStart + min
    return { start: round3(snappedStart), end: round3(snappedEnd), snapped: false }
  }

  const ordered = [...segments].sort((a, b) => a.start - b.start)
  const containingStart = ordered.find(
    (segment) => start >= segment.start - 0.05 && start < segment.end - 0.05,
  )
  let snappedStart: number
  if (containingStart) {
    snappedStart = containingStart.start
  } else {
    const next = ordered.find((segment) => segment.start >= start - 0.2)
    snappedStart = next ? next.start : ordered[ordered.length - 1].start
  }

  const containingEnd = ordered.find(
    (segment) => end > segment.start + 0.05 && end <= segment.end + 0.05,
  )
  let snappedEnd: number
  if (containingEnd) {
    snappedEnd = containingEnd.end
  } else {
    const prev = [...ordered].reverse().find((segment) => segment.end <= end + 0.2)
    snappedEnd = prev ? prev.end : ordered[0].end
  }

  if (snappedEnd <= snappedStart) {
    const segment = ordered.find((item) => item.start >= snappedStart) ?? ordered[ordered.length - 1]
    snappedStart = segment.start
    snappedEnd = segment.end
  }

  while (snappedEnd - snappedStart < min) {
    const next = ordered.find((segment) => segment.start >= snappedEnd - 0.05 && segment.end > snappedEnd)
    if (!next) break
    if (next.end - snappedStart > max && snappedEnd - snappedStart >= min * 0.66) break
    snappedEnd = next.end
  }

  while (snappedEnd - snappedStart > max) {
    const prev = [...ordered].reverse().find(
      (segment) => segment.end < snappedEnd - 0.05 && segment.end > snappedStart,
    )
    if (!prev) break
    if (prev.end - snappedStart < min) break
    snappedEnd = prev.end
  }

  let snapped = true
  if (snappedEnd - snappedStart > max) {
    snappedEnd = snappedStart + max
    snapped = false
  }

  return { start: round3(snappedStart), end: round3(Math.max(snappedEnd, snappedStart + 0.2)), snapped }
}
