import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { scheduleApprovedClip } from "@/lib/pipeline/jobs"

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const clip = await prisma.clip.findFirst({ where: { id, userId: user.id } })
    if (!clip) throw new HttpError(404, "Clip not found.")
    if (clip.status === "published" || clip.status === "uploaded") {
      throw new HttpError(400, "This clip is already published.")
    }
    if (clip.status === "approved") {
      return Response.json({ clip, scheduledJobId: null, alreadyApproved: true })
    }
    if (!clip.outputKey) throw new HttpError(400, "Render the clip before approving it.")
    const updated = await prisma.clip.update({ where: { id }, data: { status: "approved", error: "" } })
    const scheduled = await scheduleApprovedClip(prisma, id)
    return Response.json({ clip: updated, scheduledJobId: scheduled?.job.id ?? null })
  })
}
