import { describe, expect, it } from "vitest"

import { buildDailySlots } from "@/lib/import/schedule"

describe("buildDailySlots", () => {
  it("schedules 8:00 AM and 6:30 PM skipping past slots", () => {
    // Dec 27, 2026 at 3:00 PM local time
    const now = new Date(2026, 11, 27, 15, 0, 0, 0)
    const slots = buildDailySlots(4, now)
    expect(slots).toHaveLength(4)
    expect([slots[0].getDate(), slots[0].getHours(), slots[0].getMinutes()]).toEqual([27, 18, 30])
    expect([slots[1].getDate(), slots[1].getHours(), slots[1].getMinutes()]).toEqual([28, 8, 0])
    expect([slots[2].getDate(), slots[2].getHours(), slots[2].getMinutes()]).toEqual([28, 18, 30])
    expect([slots[3].getDate(), slots[3].getHours(), slots[3].getMinutes()]).toEqual([29, 8, 0])
  })

  it("includes 8:00 AM same day when called early morning", () => {
    const now = new Date(2026, 11, 27, 7, 0, 0, 0)
    const slots = buildDailySlots(2, now)
    expect([slots[0].getDate(), slots[0].getHours(), slots[0].getMinutes()]).toEqual([27, 8, 0])
    expect([slots[1].getDate(), slots[1].getHours(), slots[1].getMinutes()]).toEqual([27, 18, 30])
  })

  it("returns empty array for count 0", () => {
    expect(buildDailySlots(0)).toEqual([])
  })
})
