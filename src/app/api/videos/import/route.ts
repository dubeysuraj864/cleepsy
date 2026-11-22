import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { parseYoutubeUrl, permissionRecord } from "@/lib/import/ytdlp"
import { hasActiveVideoJob, enqueueJob } from "@/lib/queue/store"
import { getSettings } from "@/lib/settings/store"
import { diskStatus, ensureStorage, resolveStorageDir } from "@/lib/storage/disk"

export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    const body = await readJson<{ url?: string; permissionConfirmed?: boolean }>(request)
    const permission = permissionRecord(body.permissionConfirmed === true)
    const url = parseYoutubeUrl(body.url || "")
    if (await hasActiveVideoJob(prisma)) {
      throw new HttpError(409, "Shortbay is already working on a video. It processes one at a time.")
    }
    const settings = await getSettings(prisma)
    const storage = await ensureStorage(resolveStorageDir(settings.storageDir, process.env.STORAGE_DIR))
    const disk = diskStatus(storage.root, settings.diskWarnThresholdGb)
    if (disk.blocked) throw new HttpError(507, "Free disk space is below 2 GB. Free some space before importing.")
    const video = await prisma.sourceVideo.create({
      data: {
        title: "YouTube import",
        sourceType: "youtube",
        sourceUrl: url,
        localPath: "",
        ...permission,
      },
    })
    const queued = await enqueueJob(prisma, { type: "import_youtube", sourceVideoId: video.id, unique: true })
    return Response.json({ videoId: video.id, jobId: queued.job.id }, { status: 201 })
  })
}
