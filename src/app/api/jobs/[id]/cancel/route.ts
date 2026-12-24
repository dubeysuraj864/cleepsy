import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { forceStopJob } from "@/lib/queue/store"

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const result = await forceStopJob(prisma, user.id, id)
    return Response.json({ ok: true, ...result })
  })
}
