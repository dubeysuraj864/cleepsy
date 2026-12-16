import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { assertCanStartSource } from "@/lib/billing/plan"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import { parseYoutubeUrl, permissionRecord } from "@/lib/import/ytdlp"
import { enqueueJob, startVideoExclusive } from "@/lib/queue/store"
import { workerMode } from "@/lib/queue/heartbeat"
import { storageContext } from "@/lib/storage/context"
import { styleForNewVideo } from "@/lib/styles/store"
import { diskStatus } from "@/lib/storage/disk"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<{ url?: string; permissionConfirmed?: boolean; styleId?: string }>(request)
    const permission = permissionRecord(body.permissionConfirmed === true)
    const url = parseYoutubeUrl(body.url || "")
    await assertCanStartSource(prisma, user.id)
    // Only check local disk when the web process itself downloads (inline + local storage).
    // With an external worker (e.g. Vercel) or R2, the worker checks its own disk on pickup.
    if (workerMode() === "inline") {
      const { local, driver, settings } = await storageContext(prisma)
      if (driver === "local" && diskStatus(local.root, settings.diskWarnThresholdGb).blocked) {
        throw new HttpError(507, "Free disk space is below 2 GB. Free some space before importing.")
      }
    }
    const styleId = await styleForNewVideo(prisma, user.id, body.styleId)
    const { video, queued } = await startVideoExclusive(prisma, user.id, async (tx) => {
      const video = await tx.sourceVideo.create({
        data: {
          userId: user.id,
          styleId,
          title: "YouTube import",
          sourceType: "youtube",
          sourceUrl: url,
          ...permission,
        },
      })
      const queued = await enqueueJob(tx, { type: "import_youtube", sourceVideoId: video.id, unique: true })
      return { video, queued }
    })
    return Response.json({ videoId: video.id, jobId: queued.job.id }, { status: 201 })
  })
}
