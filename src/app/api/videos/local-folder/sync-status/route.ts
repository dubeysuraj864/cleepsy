import { google } from "googleapis"
import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import {
  fetchRecentInstagramMedia,
  reconcileLocalItem,
  type RemoteInstagramMedia,
  type RemoteYoutubeVideo,
} from "@/lib/import/reconcile"
import { getInstagramCredentials } from "@/lib/instagram/service"
import { authorizedClient, youtubeConnection } from "@/lib/youtube/google"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"

type SyncBody = {
  items?: Array<{ filePath: string; title: string }>
}

async function fetchRecentYoutubeVideos(userId: string): Promise<RemoteYoutubeVideo[]> {
  const conn = await youtubeConnection(prisma, userId)
  if (!conn) return []
  const auth = await authorizedClient(prisma, userId)
  const yt = google.youtube({ version: "v3", auth })

  // Using channels.list + playlistItems.list costs only 2 quota units total (vs 100 for search.list).
  const channelRes = await yt.channels.list({
    part: ["contentDetails"],
    mine: true,
    maxResults: 1,
  })
  const uploadsPlaylistId = channelRes.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
  if (!uploadsPlaylistId) return []

  const listRes = await yt.playlistItems.list({
    part: ["snippet"],
    playlistId: uploadsPlaylistId,
    maxResults: 50,
  })
  const videos: RemoteYoutubeVideo[] = []
  for (const item of listRes.data.items ?? []) {
    const videoId = item.snippet?.resourceId?.videoId || ""
    if (!videoId) continue
    videos.push({
      videoId,
      title: item.snippet?.title || "",
      description: item.snippet?.description || "",
      url: `https://youtube.com/shorts/${videoId}`,
    })
  }
  return videos
}

/** Reconciles local folder items against DB uploads, live YouTube uploads, and live Instagram Reels. */
export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<SyncBody>(request)
    const items = Array.isArray(body.items) ? body.items : []
    if (items.length === 0) throw new HttpError(400, "No items provided to sync.")

    let youtubeVideos: RemoteYoutubeVideo[] = []
    let youtubeError = ""
    let instagramMedia: RemoteInstagramMedia[] = []
    let instagramError = ""

    const [ytResult, igResult, dbVideos] = await Promise.allSettled([
      fetchRecentYoutubeVideos(user.id),
      (async () => {
        const creds = await getInstagramCredentials(prisma, user.id)
        if (!creds) return []
        return fetchRecentInstagramMedia({
          accountId: creds.accountId,
          accessToken: creds.accessToken,
          limit: 50,
        })
      })(),
      prisma.sourceVideo.findMany({
        where: { userId: user.id, sourceUrl: { in: items.map((i) => `file://${i.filePath}`) } },
        include: {
          clips: {
            include: { uploads: true },
          },
        },
      }),
    ])

    if (ytResult.status === "fulfilled") youtubeVideos = ytResult.value
    else youtubeError = ytResult.reason instanceof Error ? ytResult.reason.message : "Could not check YouTube."

    if (igResult.status === "fulfilled") instagramMedia = igResult.value
    else instagramError = igResult.reason instanceof Error ? igResult.reason.message : "Could not check Instagram."

    const dbBySourceUrl = new Map(
      dbResult(dbVideos).map((video) => [video.sourceUrl, video]),
    )

    const statuses: Record<
      string,
      {
        imported: boolean
        clipId?: string
        youtube: { uploaded: boolean; videoId?: string; url?: string; matchedBy?: string }
        instagram: { uploaded: boolean; mediaId?: string; permalink?: string; matchedBy?: string }
      }
    > = {}

    for (const item of items) {
      const dbVideo = dbBySourceUrl.get(`file://${item.filePath}`)
      const clip = dbVideo?.clips?.[0]
      const uploads = clip?.uploads ?? []
      const match = reconcileLocalItem({
        title: item.title,
        clipId: clip?.id ?? null,
        dbUploads: uploads.map((u) => ({
          platform: u.platform,
          status: u.status,
          youtubeVideoId: u.youtubeVideoId,
        })),
        youtubeVideos,
        instagramMedia,
      })
      statuses[item.filePath] = {
        imported: Boolean(dbVideo),
        clipId: clip?.id,
        youtube: match.youtube,
        instagram: match.instagram,
      }
    }

    return Response.json({
      statuses,
      counts: {
        youtubeChecked: youtubeVideos.length,
        instagramChecked: instagramMedia.length,
        youtubeUploaded: Object.values(statuses).filter((s) => s.youtube.uploaded).length,
        instagramUploaded: Object.values(statuses).filter((s) => s.instagram.uploaded).length,
      },
      youtubeError: youtubeError || undefined,
      instagramError: instagramError || undefined,
    })
  })
}

function dbResult<T>(settled: PromiseSettledResult<T[]>): T[] {
  return settled.status === "fulfilled" ? settled.value : []
}
