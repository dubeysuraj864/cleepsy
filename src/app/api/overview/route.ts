import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { youtubeConnection } from "@/lib/youtube/google"
import { prisma } from "@/lib/db"
import { getSettings, publicSettings } from "@/lib/settings/store"
import { workerHealth } from "@/lib/queue/heartbeat"
import { serverAiSummary } from "@/lib/system/doctor"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const settings = await getSettings(prisma, user.id)
    const [sources, clips, pendingApprovals, scheduled, published, activeJobs, recent] = await Promise.all([
      prisma.sourceVideo.count({ where: { userId: user.id } }),
      prisma.clip.count({ where: { userId: user.id } }),
      prisma.clip.count({ where: { userId: user.id, status: "ready" } }),
      prisma.upload.count({ where: { userId: user.id, status: "scheduled" } }),
      prisma.upload.count({ where: { userId: user.id, status: "uploaded" } }),
      prisma.job.findMany({
        where: { userId: user.id, status: { in: ["pending", "running"] } },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      prisma.clip.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10, include: { sourceVideo: true } }),
    ])
    const token = await youtubeConnection(prisma, user.id)
    return Response.json({
      counts: { sources, clips, pendingApprovals, scheduled, published },
      activeJobs,
      recentClips: recent.map((clip) => ({
        id: clip.id,
        title: clip.title,
        status: clip.status,
        startSec: clip.startSec,
        endSec: clip.endSec,
        confidence: clip.confidence,
        sourceTitle: clip.sourceVideo.title,
        rendered: Boolean(clip.outputKey),
      })),
      youtube: {
        connected: Boolean(token && settings.youtubeChannelId),
        channelTitle: settings.youtubeChannelTitle,
        channelId: settings.youtubeChannelId,
      },
      ai: serverAiSummary(settings.ollamaModel),
      ...(await workerHealth(prisma)),
      settings: publicSettings(settings),
      user,
    })
  })
}
