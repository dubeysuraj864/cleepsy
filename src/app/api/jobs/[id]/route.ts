import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const job = await prisma.job.findFirst({ where: { id, userId: user.id } })
    if (!job) throw new HttpError(404, "Job not found.")
    return Response.json({ job })
  })
}
