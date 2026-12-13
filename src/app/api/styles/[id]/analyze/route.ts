import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { enqueueJob } from "@/lib/queue/store"
import { ownedStyle, publicStyle } from "@/lib/styles/store"

/** Queues a worker job that measures the samples and, with Claude, reads their look. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const style = await ownedStyle(prisma, user.id, id)
    if (!style.assets.some((asset) => asset.kind === "sample" || asset.kind === "reference")) {
      throw new HttpError(400, "Add a sample Short or a reference image first.")
    }
    if (style.status === "analyzing") throw new HttpError(409, "This style is already being analyzed.")
    const updated = await prisma.style.update({
      where: { id: style.id },
      data: { status: "analyzing", error: "" },
      include: { assets: true },
    })
    await enqueueJob(prisma, { type: "analyze_style", userId: user.id, payload: { styleId: style.id }, maxAttempts: 2 })
    return Response.json({ style: publicStyle(updated) }, { status: 202 })
  })
}
