import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { listMyChannels, setYoutubeChannel } from "@/lib/youtube/google"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const channels = await listMyChannels(prisma, user.id)
    return Response.json({ channels })
  })
}

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<{ channelId?: string }>(request)
    const channels = await listMyChannels(prisma, user.id)
    const channel = channels.find((item) => item.id === body.channelId) || channels[0]
    if (!channel) throw new HttpError(404, "No YouTube channel was returned for this account.")
    await setYoutubeChannel(prisma, user.id, channel)
    return Response.json({ channel })
  })
}
