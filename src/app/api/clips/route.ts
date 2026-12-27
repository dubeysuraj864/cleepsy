import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const status = request.nextUrl.searchParams.get("status")
    const clips = await prisma.clip.findMany({
      where: status ? { userId: user.id, status } : { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        sourceVideo: true,
        uploads: { orderBy: { createdAt: "desc" }, take: 10 },
        jobs: {
          where: { status: { in: ["pending", "running"] } },
          orderBy: { createdAt: "desc" },
          take: 6,
          select: { id: true, type: true, status: true, progress: true, message: true, nextRunAt: true, payloadJson: true },
        },
      },
    })
    return Response.json({
      clips: clips.map((clip) => ({
        ...clip,
        hashtags: JSON.parse(clip.hashtagsJson || "[]"),
        scores: JSON.parse(clip.scoreJson || "{}"),
        sourceTitle: clip.sourceVideo.title,
      })),
    })
  })
}
