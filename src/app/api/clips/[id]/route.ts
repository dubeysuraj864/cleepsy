import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { normalizeHashtags } from "@/lib/highlights/parse"
import { getSettings } from "@/lib/settings/store"
import { removeIfInside, resolveStorageDir } from "@/lib/storage/disk"

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const clip = await prisma.clip.findUnique({ where: { id } })
    if (!clip) throw new HttpError(404, "Clip not found.")
    const body = await readJson<{
      title?: string
      description?: string
      hashtags?: string[]
      startSec?: number
      endSec?: number
    }>(request)
    const data: Record<string, unknown> = {}
    if (body.title !== undefined) data.title = String(body.title).trim().slice(0, 100)
    if (body.description !== undefined) data.description = String(body.description).slice(0, 4500)
    if (body.hashtags !== undefined) data.hashtagsJson = JSON.stringify(normalizeHashtags(body.hashtags, String(body.title || clip.title)))
    const start = body.startSec === undefined ? clip.startSec : Number(body.startSec)
    const end = body.endSec === undefined ? clip.endSec : Number(body.endSec)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      throw new HttpError(400, "The end time has to be after the start time.")
    }
    data.startSec = start
    data.endSec = end
    if (start !== clip.startSec || end !== clip.endSec) {
      data.status = "candidate"
      data.outputPath = ""
    }
    const updated = await prisma.clip.update({ where: { id }, data })
    return Response.json({ clip: updated })
  })
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const clip = await prisma.clip.findUnique({ where: { id } })
    if (!clip) throw new HttpError(404, "Clip not found.")
    const settings = await getSettings(prisma)
    if (clip.outputPath) {
      await removeIfInside(resolveStorageDir(settings.storageDir, process.env.STORAGE_DIR), clip.outputPath).catch(() => undefined)
    }
    await prisma.clip.delete({ where: { id } })
    return Response.json({ ok: true })
  })
}
