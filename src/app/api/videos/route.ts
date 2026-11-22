import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const videos = await prisma.sourceVideo.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { clips: true } } },
    })
    return Response.json({ videos })
  })
}
