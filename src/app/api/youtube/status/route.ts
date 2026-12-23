import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { youtubeConnection } from "@/lib/youtube/google"
import { prisma } from "@/lib/db"
import { composeSettings, getServerSettings, getUserSettings, publicSettings } from "@/lib/settings/store"
import { quotaDay } from "@/lib/youtube/policy"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const [server, prefs, token, uploads] = await Promise.all([
      getServerSettings(prisma),
      getUserSettings(prisma, user.id),
      youtubeConnection(prisma, user.id),
      prisma.upload.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 30, include: { clip: true } }),
    ])
    const settings = composeSettings(server, user.id, prefs, token)
    const today = quotaDay(new Date())
    const used = settings.quotaDay === today ? settings.quotaUnitsUsed : 0
    return Response.json({
      // Tokens without a chosen channel are a half-finished connect, not a connection.
      connected: Boolean(token && settings.youtubeChannelId),
      channelId: settings.youtubeChannelId,
      channelTitle: settings.youtubeChannelTitle,
      quota: { used, limit: settings.quotaLimit, remaining: Math.max(0, settings.quotaLimit - used), day: today },
      uploads,
      settings: publicSettings(settings),
    })
  })
}
