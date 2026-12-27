import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"
import { canRenderReel } from "@/lib/billing/plan"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { enqueueJob } from "@/lib/queue/store"

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const clip = await prisma.clip.findFirst({ where: { id, userId: user.id } })
    if (!clip) throw new HttpError(404, "Clip not found.")
    if (clip.status === "published" || clip.status === "uploaded") {
      throw new HttpError(400, "This clip is already published.")
    }
    const allowed = await canRenderReel(prisma, user.id, clip.id)
    if (!allowed.ok) throw new HttpError(402, allowed.message)
    const queued = await enqueueJob(prisma, {
      type: "render_clip",
      clipId: clip.id,
      sourceVideoId: clip.sourceVideoId,
      unique: true,
    })
    return Response.json({ jobId: queued.job.id, created: queued.created })
  })
}
