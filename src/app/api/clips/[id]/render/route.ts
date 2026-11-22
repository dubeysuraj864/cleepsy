import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { enqueueJob } from "@/lib/queue/store"

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const clip = await prisma.clip.findUnique({ where: { id } })
    if (!clip) throw new HttpError(404, "Clip not found.")
    const queued = await enqueueJob(prisma, {
      type: "render_clip",
      clipId: clip.id,
      sourceVideoId: clip.sourceVideoId,
      unique: true,
    })
    return Response.json({ jobId: queued.job.id, created: queued.created })
  })
}
