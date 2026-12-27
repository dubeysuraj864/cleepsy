/**
 * Helpers to normalize titles/captions and reconcile local folder videos
 * against already-uploaded YouTube videos, Instagram Reels, and Cleepsy DB rows.
 */

export type RemoteYoutubeVideo = {
  videoId: string
  title: string
  description?: string
  url: string
}

export type RemoteInstagramMedia = {
  mediaId: string
  caption: string
  permalink: string
  timestamp?: string
}

export type MatchResult = {
  youtube: { uploaded: boolean; videoId?: string; url?: string; matchedBy?: "db" | "youtube_title" | "marker" }
  instagram: { uploaded: boolean; mediaId?: string; permalink?: string; matchedBy?: "db" | "instagram_caption" }
}

/**
 * Normalizes a video title or caption first line for resilient fuzzy equality:
 * - Lowercases
 * - Converts curly quotes/dashes/ellipses to ASCII or spaces
 * - Strips hashtags, emojis/symbols, and leading numeric index prefixes
 * - Collapses whitespace
 */
export function normalizeMatchTitle(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, " ")
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/^\d+[-_\s.]+/, "")
    .replace(/[^\p{L}\p{N}'\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function firstCaptionLine(caption: string): string {
  const lines = caption.replace(/\r\n/g, "\n").split("\n")
  const first = lines.find((line) => line.trim().length > 0) || ""
  return first.trim()
}

export function titlesMatch(a: string, b: string): boolean {
  const na = normalizeMatchTitle(a)
  const nb = normalizeMatchTitle(b)
  if (!na || !nb) return false
  if (na === nb) return true
  // Allow safe prefix match when one platform truncated a long title (min 18 chars)
  const shorter = na.length <= nb.length ? na : nb
  const longer = na.length <= nb.length ? nb : na
  if (shorter.length >= 18 && longer.startsWith(shorter)) return true
  return false
}

export function reconcileLocalItem(input: {
  title: string
  clipId?: string | null
  dbUploads: Array<{ platform: string; status: string; youtubeVideoId: string }>
  youtubeVideos: RemoteYoutubeVideo[]
  instagramMedia: RemoteInstagramMedia[]
}): MatchResult {
  const result: MatchResult = {
    youtube: { uploaded: false },
    instagram: { uploaded: false },
  }

  // 1. Check DB uploads first
  for (const u of input.dbUploads) {
    const done = u.status === "uploaded" || u.status === "scheduled" || Boolean(u.youtubeVideoId)
    if (!done) continue
    if (!u.platform || u.platform === "youtube" || u.platform === "youtube_studio") {
      result.youtube = {
        uploaded: true,
        videoId: u.youtubeVideoId || undefined,
        url: u.youtubeVideoId ? `https://youtube.com/shorts/${u.youtubeVideoId}` : undefined,
        matchedBy: "db",
      }
    } else if (u.platform === "instagram" || u.platform === "instagram_manual") {
      result.instagram = {
        uploaded: true,
        mediaId: u.youtubeVideoId || undefined,
        permalink: u.youtubeVideoId?.startsWith("http") ? u.youtubeVideoId : undefined,
        matchedBy: "db",
      }
    }
  }

  // 2. Check live YouTube channel videos (marker first, then normalized title)
  if (!result.youtube.uploaded) {
    const marker = input.clipId ? `cleepsy:${input.clipId}` : ""
    const match = input.youtubeVideos.find(
      (v) => (marker && v.description?.includes(marker)) || titlesMatch(input.title, v.title),
    )
    if (match) {
      result.youtube = {
        uploaded: true,
        videoId: match.videoId,
        url: match.url,
        matchedBy: marker && match.description?.includes(marker) ? "marker" : "youtube_title",
      }
    }
  }

  // 3. Check live Instagram Reels / media captions
  if (!result.instagram.uploaded) {
    const match = input.instagramMedia.find((m) => titlesMatch(input.title, firstCaptionLine(m.caption || "")))
    if (match) {
      result.instagram = {
        uploaded: true,
        mediaId: match.mediaId,
        permalink: match.permalink,
        matchedBy: "instagram_caption",
      }
    }
  }

  return result
}

export async function fetchRecentInstagramMedia(input: {
  accountId: string
  accessToken: string
  limit?: number
}): Promise<RemoteInstagramMedia[]> {
  const base = input.accessToken.trim().startsWith("IG")
    ? "https://graph.instagram.com/v21.0"
    : "https://graph.facebook.com/v21.0"
  const target = base.includes("graph.instagram.com") ? "me" : encodeURIComponent(input.accountId)
  const limit = Math.min(100, Math.max(1, input.limit ?? 50))
  const url = `${base}/${target}/media?fields=id,caption,permalink,timestamp&limit=${limit}&access_token=${encodeURIComponent(input.accessToken)}`
  const res = await fetch(url, { cache: "no-store" })
  const data = (await res.json().catch(() => ({}))) as {
    data?: Array<{ id?: string; caption?: string; permalink?: string; timestamp?: string }>
    error?: { message?: string }
  }
  if (!res.ok) {
    throw new Error(data.error?.message || "Could not fetch Instagram media list.")
  }
  return (data.data ?? [])
    .filter((row): row is { id: string; caption?: string; permalink?: string; timestamp?: string } => Boolean(row.id))
    .map((row) => ({
      mediaId: row.id,
      caption: row.caption || "",
      permalink: row.permalink || "",
      timestamp: row.timestamp,
    }))
}
