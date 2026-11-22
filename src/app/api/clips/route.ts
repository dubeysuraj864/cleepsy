import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const status = request.nextUrl.searchParams.get("status")
    const clips = await prisma.clip.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "desc" },
      include: { sourceVideo: true, uploads: { orderBy: { createdAt: "desc" }, take: 1 } },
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
