import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { normalizeHashtags } from "@/lib/highlights/parse"
import { maybeDeleteSource } from "@/lib/pipeline/jobs"
import { getSettings } from "@/lib/settings/store"
import { storageContext } from "@/lib/storage/context"

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const clip = await prisma.clip.findFirst({ where: { id, userId: user.id } })
    if (!clip) throw new HttpError(404, "Clip not found.")
    if (clip.status === "published" || clip.status === "uploaded") {
      throw new HttpError(400, "Published clips cannot be edited or re-cut.")
    }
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
      data.outputKey = ""
    }
    const updated = await prisma.clip.update({ where: { id }, data })
    return Response.json({ clip: updated })
  })
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const clip = await prisma.clip.findFirst({ where: { id, userId: user.id } })
    if (!clip) throw new HttpError(404, "Clip not found.")
    const { store } = await storageContext(prisma, user.id)
    if (clip.outputKey) {
      await store.delete(clip.outputKey).catch(() => undefined)
    }
    await prisma.clip.delete({ where: { id } })
    const settings = await getSettings(prisma, user.id)
    if (settings.deleteSourcesAfterSuccess || store.kind === "blob") {
      await maybeDeleteSource(prisma, clip.sourceVideoId).catch(() => undefined)
    }
    return Response.json({ ok: true })
  })
}
