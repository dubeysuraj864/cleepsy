import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { usageSummary } from "@/lib/billing/plan"
import { QUOTA_COSTS } from "@/lib/constants"
import { prisma } from "@/lib/db"
import { PRICING } from "@/lib/site"
import { workerHealth } from "@/lib/queue/heartbeat"
import { getSettings } from "@/lib/settings/store"
import { quotaDay } from "@/lib/youtube/policy"

/** Plan limits plus lifetime activity, for the usage panel in the sidebar. */
export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const [usage, videos, sourceSeconds, clips, rendered, published, scheduled, activeJobs] = await Promise.all([
      usageSummary(prisma, user.id),
      prisma.sourceVideo.count({ where: { userId: user.id } }),
      prisma.sourceVideo.aggregate({ where: { userId: user.id }, _sum: { durationSec: true } }),
      prisma.clip.count({ where: { userId: user.id } }),
      prisma.clip.count({ where: { userId: user.id, outputKey: { not: "" } } }),
      prisma.upload.count({ where: { userId: user.id, status: "uploaded" } }),
      prisma.upload.count({ where: { userId: user.id, status: { in: ["pending", "uploading", "scheduled"] } } }),
      prisma.job.count({ where: { userId: user.id, status: { in: ["pending", "running"] } } }),
    ])
    // Limits that apply even when billing is off: worker disk space and YouTube's daily quota.
    const [settings, health, allMinutes, allReels] = await Promise.all([
      getSettings(prisma, user.id),
      workerHealth(prisma),
      prisma.usageEvent.aggregate({ where: { userId: user.id, kind: "source_minutes" }, _sum: { amount: true } }),
      prisma.usageEvent.count({ where: { userId: user.id, kind: "reel" } }),
    ])
    const disk = health.disk
      ? { freeBytes: health.disk.freeBytes, warn: health.disk.warn, blocked: health.disk.blocked }
      : { freeBytes: null, warn: false, blocked: false }
    const quotaUsed = settings.quotaDay === quotaDay(new Date()) ? settings.quotaUnitsUsed : 0
    const quotaLeft = Math.max(0, settings.quotaLimit - quotaUsed)
    const minutesUsed = allMinutes._sum.amount ?? 0
    return Response.json({
      ...usage,
      workerMode: health.worker.mode,
      workerState: health.worker.state,
      disk: { freeBytes: disk.freeBytes, warn: disk.warn, blocked: disk.blocked },
      youtube: {
        connected: Boolean(settings.youtubeChannelId),
        unitsUsed: quotaUsed,
        unitsLimit: settings.quotaLimit,
        uploadsLeft: Math.floor(quotaLeft / QUOTA_COSTS.videosInsert),
        uploadsLimit: Math.floor(settings.quotaLimit / QUOTA_COSTS.videosInsert),
      },
      /** What the Free plan would leave, so the limits can be seen while billing is off. */
      freePlan: {
        videos: { used: videos, limit: PRICING.freeVideos, remaining: Math.max(0, PRICING.freeVideos - videos) },
        sourceMinutes: { used: minutesUsed, limit: PRICING.freeSourceMinutes, remaining: Math.max(0, PRICING.freeSourceMinutes - minutesUsed) },
        reels: { used: allReels, limit: PRICING.freeReels, remaining: Math.max(0, PRICING.freeReels - allReels) },
      },
      totals: {
        videos,
        sourceMinutes: Math.round((sourceSeconds._sum.durationSec ?? 0) / 60),
        clips,
        rendered,
        published,
        scheduled,
        activeJobs,
      },
    })
  })
}
