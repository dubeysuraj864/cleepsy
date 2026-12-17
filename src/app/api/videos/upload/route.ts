import { Readable } from "node:stream"

import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { assertCanStartSource } from "@/lib/billing/plan"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { permissionRecord } from "@/lib/import/ytdlp"
import { enqueueJob, startVideoExclusive } from "@/lib/queue/store"
import { sourceKey } from "@/lib/storage/blob"
import { storageContext } from "@/lib/storage/context"
import { styleForNewVideo } from "@/lib/styles/store"
import { diskStatus } from "@/lib/storage/disk"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const permission = permissionRecord(request.headers.get("x-permission-confirmed") === "yes")
    await assertCanStartSource(prisma, user.id)
    const { local, store, driver, settings } = await storageContext(prisma, user.id)
    if (driver === "local" && diskStatus(local.root, settings.diskWarnThresholdGb).blocked) {
      throw new HttpError(507, "Free disk space is below 2 GB. Free some space before uploading.")
    }
    if (!request.body) throw new HttpError(400, "The upload body was empty.")
    const original = decodeURIComponent(request.headers.get("x-filename") || "upload.mp4")
    const ext = /\.([a-z0-9]{2,4})$/i.exec(original)?.[1]?.toLowerCase() || "mp4"
    const styleId = await styleForNewVideo(prisma, user.id, request.headers.get("x-style-id") || undefined)
    // "uploading" holds the user's one-video slot while the file streams in.
    const video = await startVideoExclusive(prisma, user.id, (tx) =>
      tx.sourceVideo.create({
        data: {
          userId: user.id,
          styleId,
          title: original.replace(/\.[^.]+$/, "").slice(0, 120) || "Local upload",
          sourceType: "upload",
          status: "uploading",
          ...permission,
        },
      }),
    )
    // Streams straight into storage (multipart for R2), never buffering the whole file.
    const key = sourceKey(user.id, video.id, ext)
    try {
      await store.putStream(key, Readable.fromWeb(request.body as unknown as import("node:stream/web").ReadableStream))
    } catch (error) {
      await prisma.sourceVideo.delete({ where: { id: video.id } }).catch(() => undefined)
      throw error
    }
    // Together, so there is no moment where the video is neither uploading nor queued.
    const queued = await prisma.$transaction(async (tx) => {
      await tx.sourceVideo.update({ where: { id: video.id }, data: { sourceKey: key, status: "imported" } })
      return enqueueJob(tx as unknown as typeof prisma, { type: "process_video", sourceVideoId: video.id, unique: true })
    }, { maxWait: 10_000, timeout: 20_000 })
    return Response.json({ videoId: video.id, jobId: queued.job.id }, { status: 201 })
  })
}
