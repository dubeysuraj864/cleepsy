import { describe, expect, it } from "vitest"

import { buildDailySlots, TWICE_DAILY_SLOTS } from "@/lib/import/schedule"

describe("buildDailySlots", () => {
  it("defaults to 4 daily slots (8:00 AM, 1:00 PM, 6:30 PM, 10:00 PM) skipping past slots", () => {
    // Dec 27, 2026 at 3:00 PM local time
    const now = new Date(2026, 11, 27, 15, 0, 0, 0)
    const slots = buildDailySlots(5, now)
    expect(slots).toHaveLength(5)
    expect([slots[0].getDate(), slots[0].getHours(), slots[0].getMinutes()]).toEqual([27, 18, 30])
    expect([slots[1].getDate(), slots[1].getHours(), slots[1].getMinutes()]).toEqual([27, 22, 0])
    expect([slots[2].getDate(), slots[2].getHours(), slots[2].getMinutes()]).toEqual([28, 8, 0])
    expect([slots[3].getDate(), slots[3].getHours(), slots[3].getMinutes()]).toEqual([28, 13, 0])
    expect([slots[4].getDate(), slots[4].getHours(), slots[4].getMinutes()]).toEqual([28, 18, 30])
  })

  it("supports early morning start with all 4 slots same day", () => {
    const now = new Date(2026, 11, 27, 7, 0, 0, 0)
    const slots = buildDailySlots(4, now)
    expect([slots[0].getHours(), slots[0].getMinutes()]).toEqual([8, 0])
    expect([slots[1].getHours(), slots[1].getMinutes()]).toEqual([13, 0])
    expect([slots[2].getHours(), slots[2].getMinutes()]).toEqual([18, 30])
    expect([slots[3].getHours(), slots[3].getMinutes()]).toEqual([22, 0])
  })

  it("keeps twice-daily slots available when passed explicitly", () => {
    const now = new Date(2026, 11, 27, 7, 0, 0, 0)
    const slots = buildDailySlots(2, now, TWICE_DAILY_SLOTS)
    expect([slots[0].getHours(), slots[0].getMinutes()]).toEqual([8, 0])
    expect([slots[1].getHours(), slots[1].getMinutes()]).toEqual([18, 30])
  })

  it("returns empty array for count 0", () => {
    expect(buildDailySlots(0)).toEqual([])
  })
})
