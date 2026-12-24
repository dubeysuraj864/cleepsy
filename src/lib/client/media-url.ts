const DEFAULT_LOCAL_MEDIA_BASE = "http://127.0.0.1:43123"

export function localMediaBase(): string {
  const configured = process.env.NEXT_PUBLIC_LOCAL_MEDIA_URL?.trim()
  return (configured || DEFAULT_LOCAL_MEDIA_BASE).replace(/\/$/, "")
}

/**
 * When viewing the hosted Vercel UI on the same Mac running the local server,
 * fall back to `http://127.0.0.1:43123/api/media/clips/<id>` if Vercel doesn't
 * hold the local-disk MP4 file.
 */
export function localClipMediaUrl(clipId: string, suffix = ""): string | null {
  if (typeof window === "undefined") return null
  const host = window.location.hostname
  if (host === "127.0.0.1" || host === "localhost") return null
  return `${localMediaBase()}/api/media/clips/${clipId}${suffix}`
}
