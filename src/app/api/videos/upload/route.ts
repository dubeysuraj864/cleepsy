import { createWriteStream } from "node:fs"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import path from "node:path"

import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { permissionRecord } from "@/lib/import/ytdlp"
import { enqueueJob, hasActiveVideoJob } from "@/lib/queue/store"
import { getSettings } from "@/lib/settings/store"
import { diskStatus, ensureStorage, resolveStorageDir } from "@/lib/storage/disk"

export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    const permission = permissionRecord(request.headers.get("x-permission-confirmed") === "yes")
    if (await hasActiveVideoJob(prisma)) {
      throw new HttpError(409, "Shortbay is already working on a video. It processes one at a time.")
    }
    const settings = await getSettings(prisma)
    const storage = await ensureStorage(resolveStorageDir(settings.storageDir, process.env.STORAGE_DIR))
    const disk = diskStatus(storage.root, settings.diskWarnThresholdGb)
    if (disk.blocked) throw new HttpError(507, "Free disk space is below 2 GB. Free some space before uploading.")
    if (!request.body) throw new HttpError(400, "The upload body was empty.")
    const original = decodeURIComponent(request.headers.get("x-filename") || "upload.mp4")
    const safe = original.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "upload.mp4"
    const video = await prisma.sourceVideo.create({
      data: {
        title: original.replace(/\.[^.]+$/, "").slice(0, 120) || "Local upload",
        sourceType: "upload",
        localPath: "",
        ...permission,
      },
    })
    const dest = path.join(storage.sources, `${video.id}-${safe}`)
    await pipeline(Readable.fromWeb(request.body as unknown as import("node:stream/web").ReadableStream), createWriteStream(dest))
    await prisma.sourceVideo.update({ where: { id: video.id }, data: { localPath: dest } })
    const queued = await enqueueJob(prisma, { type: "process_video", sourceVideoId: video.id, unique: true })
    return Response.json({ videoId: video.id, jobId: queued.job.id }, { status: 201 })
  })
}
