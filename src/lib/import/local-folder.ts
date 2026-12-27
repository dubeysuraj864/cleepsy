import { readdir, readFile, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

const VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm", ".m4v"])
const CAPTION_NAMES = ["caption.txt", "description.txt", "meta.txt"]
const COVER_NAMES = ["cover.png", "cover.jpg", "cover.jpeg", "thumbnail.png", "thumbnail.jpg"]

export type ParsedCaption = {
  title: string
  description: string
  hashtags: string[]
}

export type LocalFolderItem = {
  filePath: string
  fileName: string
  folderName: string
  sizeBytes: number
  title: string
  description: string
  hashtags: string[]
  captionPath: string | null
  coverPath: string | null
}

/** Expands a leading `~` and resolves to an absolute normalized path. */
export function resolveLocalFolderPath(rawPath: string): string {
  const trimmed = rawPath.trim()
  if (!trimmed) return ""
  const expanded =
    trimmed === "~"
      ? os.homedir()
      : trimmed.startsWith("~/")
        ? path.join(os.homedir(), trimmed.slice(2))
        : trimmed
  return path.resolve(expanded)
}

/** Builds a readable title from a video filename or parent folder name. */
export function titleFromFilename(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").replace(/^\d+[-_\s]+/, "")
  const spaced = base.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim()
  if (!spaced) return "Untitled video"
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/**
 * Parses a companion caption.txt file:
 * - First non-empty line becomes the title (up to 100 chars).
 * - Hashtags (#word) are extracted anywhere in the text.
 * - Remaining body lines become the description.
 */
export function parseCaptionText(raw: string, fallbackTitle: string): ParsedCaption {
  const normalized = raw.replace(/\r\n/g, "\n").trim()
  if (!normalized) {
    return { title: fallbackTitle.slice(0, 100), description: "", hashtags: ["#Shorts"] }
  }
  const lines = normalized.split("\n")
  const firstIdx = lines.findIndex((line) => line.trim().length > 0)
  const titleLine = firstIdx >= 0 ? lines[firstIdx].trim() : fallbackTitle
  const hashtags = Array.from(
    new Set((normalized.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((tag) => tag.trim())),
  )

  const bodyLines = lines
    .slice(firstIdx + 1)
    .filter((line) => {
      const trimmed = line.trim()
      if (!trimmed) return true
      // Drop pure trailing hashtag-only lines so description stays clean
      return !/^(#[\p{L}\p{N}_]+\s*)+$/u.test(trimmed)
    })
  const description = bodyLines.join("\n").trim().slice(0, 4800)

  return {
    title: (titleLine || fallbackTitle).slice(0, 100),
    description,
    hashtags: hashtags.length > 0 ? hashtags.slice(0, 30) : ["#Shorts"],
  }
}

async function findSiblingFile(dir: string, names: string[]): Promise<string | null> {
  for (const name of names) {
    const candidate = path.join(dir, name)
    const info = await stat(candidate).catch(() => null)
    if (info?.isFile()) return candidate
  }
  return null
}

async function collectVideos(
  dir: string,
  rootDir: string,
  depth: number,
  maxDepth: number,
  out: LocalFolderItem[],
): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

  const captionPath = await findSiblingFile(dir, CAPTION_NAMES)
  const coverPath = await findSiblingFile(dir, COVER_NAMES)
  let rawCaption = ""
  if (captionPath) {
    rawCaption = await readFile(captionPath, "utf8").catch(() => "")
  }

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue
    const fullPath = path.join(dir, entry.name)
    if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase()
      if (!VIDEO_EXTS.has(ext)) continue
      const info = await stat(fullPath).catch(() => null)
      if (!info || info.size < 1024) continue
      const fallbackTitle = titleFromFilename(entry.name)
      const parsed = rawCaption
        ? parseCaptionText(rawCaption, fallbackTitle)
        : { title: fallbackTitle, description: "", hashtags: ["#Shorts"] }
      const relativeParent = path.relative(rootDir, dir)
      out.push({
        filePath: fullPath,
        fileName: entry.name,
        folderName: relativeParent || path.basename(rootDir),
        sizeBytes: info.size,
        title: parsed.title,
        description: parsed.description,
        hashtags: parsed.hashtags,
        captionPath,
        coverPath,
      })
    } else if (entry.isDirectory() && depth < maxDepth) {
      await collectVideos(fullPath, rootDir, depth + 1, maxDepth, out)
    }
  }
}

export async function scanLocalFolder(rawPath: string, maxDepth = 2): Promise<{
  folderPath: string
  items: LocalFolderItem[]
}> {
  const folderPath = resolveLocalFolderPath(rawPath)
  if (!folderPath) throw new Error("Enter a local folder path.")
  const info = await stat(folderPath).catch(() => null)
  if (!info || !info.isDirectory()) {
    throw new Error(`Folder not found: ${folderPath}`)
  }
  const items: LocalFolderItem[] = []
  await collectVideos(folderPath, folderPath, 0, maxDepth, items)
  return { folderPath, items }
}
