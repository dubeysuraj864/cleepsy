import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { getSettings, publicSettings } from "@/lib/settings/store"
import { diskStatus, ensureStorage, resolveStorageDir } from "@/lib/storage/disk"
import { toolReport } from "@/lib/system/doctor"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const settings = await getSettings(prisma)
    const storage = await ensureStorage(resolveStorageDir(settings.storageDir, process.env.STORAGE_DIR))
    const [sources, clips, pendingApprovals, scheduled, published, activeJobs, recent] = await Promise.all([
      prisma.sourceVideo.count(),
      prisma.clip.count(),
      prisma.clip.count({ where: { status: "ready" } }),
      prisma.upload.count({ where: { status: "scheduled" } }),
      prisma.upload.count({ where: { status: "uploaded" } }),
      prisma.job.findMany({
        where: { status: { in: ["pending", "running"] } },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      prisma.clip.findMany({ orderBy: { createdAt: "desc" }, take: 5, include: { sourceVideo: true } }),
    ])
    const token = await prisma.oauthToken.findUnique({ where: { id: "default" } })
    return Response.json({
      counts: { sources, clips, pendingApprovals, scheduled, published },
      disk: diskStatus(storage.root, settings.diskWarnThresholdGb),
      activeJobs,
      recentClips: recent.map((clip) => ({
        id: clip.id,
        title: clip.title,
        status: clip.status,
        startSec: clip.startSec,
        endSec: clip.endSec,
        confidence: clip.confidence,
        sourceTitle: clip.sourceVideo.title,
      })),
      youtube: {
        connected: Boolean(token),
        channelTitle: settings.youtubeChannelTitle,
        channelId: settings.youtubeChannelId,
      },
      tools: toolReport(settings),
      settings: publicSettings(settings),
    })
  })
}
