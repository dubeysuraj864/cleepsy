import { PERMISSION_TEXT } from "../constants"
import { PermanentError } from "../http"

const ALLOWED_HOSTS = new Set(["youtube.com", "m.youtube.com", "youtu.be", "music.youtube.com"])

export function assertPermission(confirmed: boolean) {
  if (confirmed !== true) {
    throw new PermanentError("Confirm that you own this video or have permission to reuse it.")
  }
}

export function permissionRecord(confirmed: boolean, now = new Date()) {
  assertPermission(confirmed)
  return { permissionConfirmed: true, permissionText: PERMISSION_TEXT, permissionConfirmedAt: now }
}

export function parseYoutubeUrl(input: string): string {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new PermanentError("That is not a valid URL.")
  }
  const host = url.hostname.replace(/^www\./, "")
  if (!ALLOWED_HOSTS.has(host)) throw new PermanentError("Only a YouTube video URL can be imported.")
  const single =
    host === "youtu.be"
      ? url.pathname.length > 1
      : Boolean(url.searchParams.get("v")) ||
        url.pathname.startsWith("/shorts/") ||
        url.pathname.startsWith("/live/")
  if (!single) throw new PermanentError("Paste a link to one video, not a channel or playlist.")
  return url.toString()
}

export function buildYtDlpArgs(url: string, outputPath: string): string[] {
  return [
    "--no-playlist",
    "--no-progress",
    "--no-write-comments",
    "--restrict-filenames",
    "-f",
    "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b",
    "--merge-output-format",
    "mp4",
    "-o",
    outputPath,
    url,
  ]
}

export function buildLiveStatusArgs(url: string): string[] {
  return ["--no-playlist", "--skip-download", "--print", "live_status", url]
}

/** Records a stream that is live right now, from the moment it starts. Stopped with SIGINT after the record window. */
export function buildLiveRecordArgs(url: string, outputPath: string): string[] {
  return [
    "--no-playlist",
    "--no-part",
    "--no-progress",
    "-f",
    "bv*[height<=1080]+ba/b",
    "--merge-output-format",
    "mp4",
    "-o",
    outputPath,
    url,
  ]
}

export function liveRecordMinutes(): number {
  const value = Number(process.env.LIVE_RECORD_MINUTES || "20")
  return Number.isFinite(value) && value >= 1 && value <= 180 ? value : 20
}

export function downloadFailureMessage(): string {
  return "Download failed. If this video is private, age-restricted, region-locked, or protected, Shortbay will not bypass that. Upload a file you already have permission to use."
}

const BLOCKED_FLAGS = ["--cookies-from-browser", "--cookies", "--allow-unplayable-formats", "--embed-subs"]

export function assertSafeYtDlpArgs(args: string[]) {
  for (const flag of BLOCKED_FLAGS) {
    if (args.includes(flag)) throw new Error(`Refusing yt-dlp flag ${flag}.`)
  }
}
