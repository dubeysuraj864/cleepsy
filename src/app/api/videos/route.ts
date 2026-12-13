import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const videos = await prisma.sourceVideo.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { clips: true } } },
    })
    return Response.json({ videos })
  })
}
