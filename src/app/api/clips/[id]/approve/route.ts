import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { scheduleApprovedClip } from "@/lib/pipeline/jobs"

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const clip = await prisma.clip.findUnique({ where: { id } })
    if (!clip) throw new HttpError(404, "Clip not found.")
    if (!clip.outputPath) throw new HttpError(400, "Render the clip before approving it.")
    const updated = await prisma.clip.update({ where: { id }, data: { status: "approved", error: "" } })
    const scheduled = await scheduleApprovedClip(prisma, id)
    return Response.json({ clip: updated, scheduledJobId: scheduled?.job.id ?? null })
  })
}
