import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { INSTAGRAM_PLATFORM, instagramConnection } from "@/lib/instagram/service"
import { enqueueJob } from "@/lib/queue/store"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<{
      clipId?: string
      scheduleAt?: string | null
      shareToFeed?: boolean
    }>(request)
    if (!body.clipId) throw new HttpError(400, "Choose a clip to publish to Instagram.")
    const clip = await prisma.clip.findFirst({ where: { id: body.clipId, userId: user.id } })
    if (!clip?.outputKey) throw new HttpError(400, "Render or import the clip before posting to Instagram.")

    const existing = await prisma.upload.findFirst({
      where: {
        clipId: clip.id,
        platform: { in: [INSTAGRAM_PLATFORM, "instagram_manual"] },
        status: { in: ["uploading", "uploaded", "scheduled"] },
      },
    })
    if (existing) {
      throw new HttpError(400, "This clip already has an active or completed Instagram post.")
    }

    const connection = await instagramConnection(prisma, user.id)
    if (!connection || !connection.accountId) {
      throw new HttpError(400, "Connect Instagram before publishing.")
    }

    const scheduleAt = body.scheduleAt ? new Date(body.scheduleAt) : null
    if (scheduleAt && Number.isNaN(scheduleAt.getTime())) {
      throw new HttpError(400, "That schedule time is not valid.")
    }
    const runAt = scheduleAt && scheduleAt.getTime() > Date.now() + 15_000 ? scheduleAt : new Date()

    const queued = await enqueueJob(prisma, {
      type: "upload_instagram",
      userId: user.id,
      clipId: clip.id,
      sourceVideoId: clip.sourceVideoId,
      unique: true,
      runAt,
      payload: {
        scheduleAt: scheduleAt ? scheduleAt.toISOString() : null,
        shareToFeed: body.shareToFeed !== false,
      },
    })

    return Response.json({ jobId: queued.job.id, created: queued.created })
  })
}
