import { describe, expect, it } from "vitest"

import { formatInstagramCaption } from "@/lib/instagram/service"

describe("instagram caption formatter", () => {
  it("combines title, description, and deduplicated hashtags without #Shorts", () => {
    const caption = formatInstagramCaption(
      "Mona Lisa Secret",
      "A hidden portrait beneath the paint.",
      ["#Shorts", "mystery", "#Mystery", "#mystery"],
    )
    expect(caption).toBe("Mona Lisa Secret\n\nA hidden portrait beneath the paint.\n\n#mystery #Mystery")
  })

  it("truncates captions longer than 2200 characters", () => {
    const caption = formatInstagramCaption("Title", "a".repeat(3000), ["#test"])
    expect(caption.length).toBeLessThanOrEqual(2200)
  })
})
