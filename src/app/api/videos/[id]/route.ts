import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { getSettings } from "@/lib/settings/store"
import { removeIfInside, resolveStorageDir } from "@/lib/storage/disk"

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const video = await prisma.sourceVideo.findUnique({
      where: { id },
      include: { clips: { orderBy: { startSec: "asc" } }, jobs: { orderBy: { createdAt: "desc" }, take: 8 } },
    })
    if (!video) throw new HttpError(404, "Video not found.")
    return Response.json({ video })
  })
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const video = await prisma.sourceVideo.findUnique({ where: { id }, include: { clips: true } })
    if (!video) throw new HttpError(404, "Video not found.")
    const settings = await getSettings(prisma)
    const root = resolveStorageDir(settings.storageDir, process.env.STORAGE_DIR)
    if (video.localPath) await removeIfInside(root, video.localPath).catch(() => undefined)
    for (const clip of video.clips) {
      if (clip.outputPath) await removeIfInside(root, clip.outputPath).catch(() => undefined)
    }
    await prisma.sourceVideo.delete({ where: { id } })
    return Response.json({ ok: true })
  })
}
