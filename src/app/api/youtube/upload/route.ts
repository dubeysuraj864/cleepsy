import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { enqueueJob } from "@/lib/queue/store"
import { getSettings } from "@/lib/settings/store"
import { assertPublicAllowed, normalizePrivacy } from "@/lib/youtube/policy"

export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    const body = await readJson<{
      clipId?: string
      privacy?: string
      scheduleAt?: string | null
      confirmPublic?: boolean
    }>(request)
    if (!body.clipId) throw new HttpError(400, "Choose a clip to upload.")
    const clip = await prisma.clip.findUnique({ where: { id: body.clipId } })
    if (!clip?.outputPath) throw new HttpError(400, "Render the clip before uploading it.")
    const token = await prisma.oauthToken.findUnique({ where: { id: "default" } })
    if (!token) throw new HttpError(400, "Connect YouTube before uploading.")
    const settings = await getSettings(prisma)
    const privacy = normalizePrivacy(body.privacy || settings.defaultPrivacy)
    const gate = assertPublicAllowed({
      privacy,
      confirmPublic: Boolean(body.confirmPublic),
      allowUnattendedPublic: settings.allowUnattendedPublic,
      hasConfirmedFirstPublic: settings.hasConfirmedFirstPublic,
    })
    if (!gate.ok) throw new HttpError(409, gate.error)
    const scheduleAt = body.scheduleAt ? new Date(body.scheduleAt) : null
    if (scheduleAt && Number.isNaN(scheduleAt.getTime())) throw new HttpError(400, "That schedule time is not valid.")
    const { youtubePublishPlan } = await import("@/lib/youtube/policy")
    const plan = youtubePublishPlan({ privacy, scheduleAt, now: new Date() })
    const queued = await enqueueJob(prisma, {
      type: "upload_youtube",
      clipId: clip.id,
      sourceVideoId: clip.sourceVideoId,
      unique: true,
      runAt: plan.waitUntil ?? new Date(),
      payload: {
        privacy,
        scheduleAt: plan.publishAt ?? (plan.waitUntil ? plan.waitUntil.toISOString() : null),
        confirmPublic: Boolean(body.confirmPublic),
      },
    })
    return Response.json({ jobId: queued.job.id, created: queued.created })
  })
}
