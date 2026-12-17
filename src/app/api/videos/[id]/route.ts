import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { storageContext } from "@/lib/storage/context"

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const video = await prisma.sourceVideo.findFirst({ where: { id, userId: user.id },
      include: { clips: { orderBy: { startSec: "asc" } }, jobs: { orderBy: { createdAt: "desc" }, take: 8 } },
    })
    if (!video) throw new HttpError(404, "Video not found.")
    return Response.json({ video })
  })
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const video = await prisma.sourceVideo.findFirst({ where: { id, userId: user.id }, include: { clips: true } })
    if (!video) throw new HttpError(404, "Video not found.")
    const { store } = await storageContext(prisma, user.id)
    if (video.sourceKey) await store.delete(video.sourceKey).catch(() => undefined)
    for (const clip of video.clips) {
      if (clip.outputKey) await store.delete(clip.outputKey).catch(() => undefined)
    }
    await prisma.sourceVideo.delete({ where: { id } })
    return Response.json({ ok: true })
  })
}
