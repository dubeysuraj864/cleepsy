export type DailySlot = {
  hour: number
  minute: number
}

export const TWICE_DAILY_SLOTS: DailySlot[] = [
  { hour: 8, minute: 0 },   // 8:00 AM
  { hour: 18, minute: 30 }, // 6:30 PM
]

export const FOUR_DAILY_SLOTS: DailySlot[] = [
  { hour: 8, minute: 0 },   // 8:00 AM
  { hour: 13, minute: 0 },  // 1:00 PM
  { hour: 18, minute: 30 }, // 6:30 PM
  { hour: 22, minute: 0 },  // 10:00 PM
]

/**
 * Generates `count` upcoming publish timestamps using the given daily time slots
 * (defaults to 8:00 AM, 1:00 PM, 6:30 PM, and 10:00 PM in local time), skipping any
 * slot within `minLeadMs` of `now`.
 */
export function buildDailySlots(
  count: number,
  now: Date = new Date(),
  slots: DailySlot[] = FOUR_DAILY_SLOTS,
  minLeadMs: number = 2 * 60 * 1000,
): Date[] {
  if (count <= 0 || slots.length === 0) return []
  const ordered = [...slots].sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute))
  const results: Date[] = []
  const earliest = now.getTime() + minLeadMs

  let dayOffset = 0
  while (results.length < count) {
    for (const slot of ordered) {
      if (results.length >= count) break
      const candidate = new Date(now)
      candidate.setHours(slot.hour, slot.minute, 0, 0)
      candidate.setDate(candidate.getDate() + dayOffset)
      if (candidate.getTime() >= earliest) {
        results.push(candidate)
      }
    }
    dayOffset += 1
  }
  return results
}
