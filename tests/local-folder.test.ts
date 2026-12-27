import { describe, expect, it } from "vitest"
import os from "node:os"
import path from "node:path"

import { parseCaptionText, resolveLocalFolderPath, titleFromFilename } from "@/lib/import/local-folder"

describe("local-folder helpers", () => {
  it("expands leading tilde to home directory", () => {
    expect(resolveLocalFolderPath("~/Downloads/lostsecrets.ai")).toBe(
      path.join(os.homedir(), "Downloads/lostsecrets.ai"),
    )
  })

  it("formats readable titles from numbered filenames", () => {
    expect(titleFromFilename("01-mona-lisa-hidden-secret.mp4")).toBe("Mona lisa hidden secret")
    expect(titleFromFilename("my_awesome_reel.mov")).toBe("My awesome reel")
  })

  it("parses caption.txt into title, body, and hashtags", () => {
    const raw = `The Mona Lisa's Hidden Secret

Is there another face hidden beneath the painting?

Follow @lostsecrets.ai for more!

#monalisa #mystery #lostsecrets`
    const parsed = parseCaptionText(raw, "Fallback")
    expect(parsed.title).toBe("The Mona Lisa's Hidden Secret")
    expect(parsed.description).toContain("Is there another face")
    expect(parsed.description).not.toContain("#monalisa #mystery #lostsecrets")
    expect(parsed.hashtags).toEqual(["#monalisa", "#mystery", "#lostsecrets"])
  })
})
