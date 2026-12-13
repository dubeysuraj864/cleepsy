import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { enqueueJob } from "@/lib/queue/store"

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const video = await prisma.sourceVideo.findFirst({ where: { id, userId: user.id }, include: { transcript: true } })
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
