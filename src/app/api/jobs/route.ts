import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const videoId = request.nextUrl.searchParams.get("videoId")
    const jobs = await prisma.job.findMany({
      where: videoId ? { sourceVideoId: videoId } : undefined,
      orderBy: { createdAt: "desc" },
      take: 40,
    })
    return Response.json({ jobs })
  })
}
