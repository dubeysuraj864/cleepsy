import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"
import { youtubeConnection } from "@/lib/youtube/google"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { enqueueJob } from "@/lib/queue/store"
import { getSettings } from "@/lib/settings/store"
import { assertPublicAllowed, normalizePrivacy } from "@/lib/youtube/policy"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<{
      clipId?: string
      privacy?: string
      scheduleAt?: string | null
      confirmPublic?: boolean
    }>(request)
    if (!body.clipId) throw new HttpError(400, "Choose a clip to upload.")
    const clip = await prisma.clip.findFirst({ where: { id: body.clipId, userId: user.id } })
    if (!clip?.outputKey) throw new HttpError(400, "Render the clip before uploading it.")
    if (clip.status === "published" || clip.status === "uploaded") {
      throw new HttpError(400, "This clip is already published on YouTube.")
    }
    const existingUpload = await prisma.upload.findFirst({
      where: {
        clipId: clip.id,
        platform: { in: ["youtube", "youtube_studio"] },
        OR: [{ youtubeVideoId: { not: "" } }, { status: { in: ["uploading", "uploaded", "scheduled"] } }],
      },
    })
    if (existingUpload) {
      throw new HttpError(400, "This clip already has an active or completed YouTube upload.")
    }
    const token = await youtubeConnection(prisma, user.id)
    if (!token) throw new HttpError(400, "Connect YouTube before uploading.")
    const settings = await getSettings(prisma, user.id)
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
