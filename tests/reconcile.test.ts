import { describe, expect, it } from "vitest"

import { firstCaptionLine, normalizeMatchTitle, reconcileLocalItem, titlesMatch } from "@/lib/import/reconcile"

describe("upload reconciliation helpers", () => {
  it("normalizes curly quotes, ellipses, prefixes, hashtags, and case", () => {
    expect(normalizeMatchTitle("01-The Mona Lisa’s Hidden Secret… #mystery")).toBe(
      "the mona lisa's hidden secret",
    )
    expect(titlesMatch("The idols of Lord Jagannath were never finished...", "The idols of Lord Jagannath were never finished #Shorts")).toBe(true)
  })

  it("handles Hindi/Unicode captions without stripping letters", () => {
    const caption = "बंद दरवाज़े के पीछे क्या था?\n\nFull story below.\n#jagannath"
    expect(firstCaptionLine(caption)).toBe("बंद दरवाज़े के पीछे क्या था?")
    expect(titlesMatch("बंद दरवाज़े के पीछे क्या था?", firstCaptionLine(caption))).toBe(true)
  })

  it("matches truncated long titles safely (min 18 chars prefix)", () => {
    expect(
      titlesMatch(
        "The Voynich Manuscript: The Book Nobody Can Read For Over 600 Years",
        "The Voynich Manuscript: The Book Nobody Can Read",
      ),
    ).toBe(true)
    expect(titlesMatch("Short title", "Short title extended extra")).toBe(false)
  })

  it("matches against DB uploads, live YouTube markers/titles, and Instagram captions", () => {
    const match = reconcileLocalItem({
      title: "The idols of Lord Jagannath were never finished...",
      clipId: "clip_123",
      dbUploads: [],
      youtubeVideos: [
        {
          videoId: "abc12345678",
          title: "Completely Different Title",
          description: "Something\n\n—\ncleepsy:clip_123",
          url: "https://youtube.com/shorts/abc12345678",
        },
      ],
      instagramMedia: [
        {
          mediaId: "18138213037758947",
          caption: "The idols of Lord Jagannath were never finished...\n\nBecause one king opened one door.",
          permalink: "https://www.instagram.com/reel/DhcVokmqYW0/",
        },
      ],
    })
    expect(match.youtube.uploaded).toBe(true)
    expect(match.youtube.matchedBy).toBe("marker")
    expect(match.instagram.uploaded).toBe(true)
    expect(match.instagram.matchedBy).toBe("instagram_caption")
    expect(match.instagram.permalink).toBe("https://www.instagram.com/reel/DhcVokmqYW0/")
  })

  it("marks DB uploads as already uploaded without needing remote API hits", () => {
    const match = reconcileLocalItem({
      title: "Test video",
      dbUploads: [{ platform: "instagram", status: "uploaded", youtubeVideoId: "18138213037758947" }],
      youtubeVideos: [],
      instagramMedia: [],
    })
    expect(match.instagram.uploaded).toBe(true)
    expect(match.instagram.matchedBy).toBe("db")
    expect(match.youtube.uploaded).toBe(false)
  })
})
