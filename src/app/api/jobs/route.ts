import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const videoId = request.nextUrl.searchParams.get("videoId")
    const jobs = await prisma.job.findMany({
      where: videoId ? { userId: user.id, sourceVideoId: videoId } : { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 40,
    })
    return Response.json({ jobs })
  })
}
