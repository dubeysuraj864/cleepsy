import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { enqueueJob } from "@/lib/queue/store"

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const video = await prisma.sourceVideo.findUnique({ where: { id }, include: { transcript: true } })
    if (!video?.transcript) throw new HttpError(400, "This video has no transcript yet.")
    const queued = await enqueueJob(prisma, {
      type: "process_video",
      sourceVideoId: id,
      unique: true,
      payload: { rerankOnly: true },
    })
    return Response.json({ jobId: queued.job.id, created: queued.created })
  })
}
