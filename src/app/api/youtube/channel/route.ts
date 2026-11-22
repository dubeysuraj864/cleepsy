import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { getSettings } from "@/lib/settings/store"
import { listMyChannels } from "@/lib/youtube/google"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const channels = await listMyChannels(prisma)
    return Response.json({ channels })
  })
}

export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    const body = await readJson<{ channelId?: string }>(request)
    await getSettings(prisma)
    const channels = await listMyChannels(prisma)
    const channel = channels.find((item) => item.id === body.channelId) || channels[0]
    if (!channel) throw new HttpError(404, "No YouTube channel was returned for this account.")
    await prisma.appSetting.update({
      where: { id: "default" },
      data: { youtubeChannelId: channel.id, youtubeChannelTitle: channel.title },
    })
    return Response.json({ channel })
  })
}
