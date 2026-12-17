import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = (await request.json().catch(() => ({}))) as { videoId?: unknown }
    const videoId = typeof body.videoId === "string" ? body.videoId.trim() : ""
    if (!videoId) return Response.json({ deleted: 0 })
    const result = await prisma.sourceVideo.deleteMany({
      where: { id: videoId, userId: user.id, status: "uploading" },
    })
    return Response.json({ deleted: result.count })
  })
}
