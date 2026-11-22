import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApi(request, async () => {
    const { id } = await context.params
    const job = await prisma.job.findUnique({ where: { id } })
    if (!job) throw new HttpError(404, "Job not found.")
    return Response.json({ job })
  })
}
