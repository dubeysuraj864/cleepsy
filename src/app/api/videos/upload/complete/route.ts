import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { enqueueJob } from "@/lib/queue/store"
import { assertKey } from "@/lib/storage/blob"
import { storageContext } from "@/lib/storage/context"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = (await request.json().catch(() => ({}))) as { videoId?: unknown; key?: unknown }
    const videoId = typeof body.videoId === "string" ? body.videoId.trim() : ""
    const rawKey = typeof body.key === "string" ? body.key.trim() : ""
    if (!videoId || !rawKey) throw new HttpError(400, "Missing videoId or key.")

    const key = assertKey(rawKey)
    if (!key.startsWith(`sources/${user.id}/${videoId}.`)) {
      throw new HttpError(403, "Upload key does not match this video.")
    }

    const video = await prisma.sourceVideo.findFirst({ where: { id: videoId, userId: user.id } })
    if (!video) throw new HttpError(404, "Upload record not found.")
    if (video.status !== "uploading") throw new HttpError(409, "Upload is already finalized.")

    const { store } = await storageContext(prisma, user.id)
    if (!(await store.exists(key))) {
      throw new HttpError(400, "Uploaded file was not found in storage.")
    }

    const queued = await prisma.$transaction(async (tx) => {
      await tx.sourceVideo.update({ where: { id: video.id }, data: { sourceKey: key, status: "imported" } })
      return enqueueJob(tx as unknown as typeof prisma, { type: "process_video", sourceVideoId: video.id, unique: true })
    }, { maxWait: 10_000, timeout: 20_000 })

    return Response.json({ videoId: video.id, jobId: queued.job.id }, { status: 201 })
  })
}
