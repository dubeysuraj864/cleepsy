import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { getSettings, publicSettings } from "@/lib/settings/store"
import { quotaDay } from "@/lib/youtube/policy"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const settings = await getSettings(prisma)
    const token = await prisma.oauthToken.findUnique({ where: { id: "default" } })
    const today = quotaDay(new Date())
    const used = settings.quotaDay === today ? settings.quotaUnitsUsed : 0
    const uploads = await prisma.upload.findMany({ orderBy: { createdAt: "desc" }, take: 30, include: { clip: true } })
    return Response.json({
      connected: Boolean(token),
      channelId: settings.youtubeChannelId,
      channelTitle: settings.youtubeChannelTitle,
      quota: { used, limit: settings.quotaLimit, remaining: Math.max(0, settings.quotaLimit - used), day: today },
      uploads,
      settings: publicSettings(settings),
    })
  })
}
