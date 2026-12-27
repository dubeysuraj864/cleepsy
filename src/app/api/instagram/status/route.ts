import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { INSTAGRAM_PLATFORM, instagramConnection } from "@/lib/instagram/service"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const [connection, uploads] = await Promise.all([
      instagramConnection(prisma, user.id),
      prisma.upload.findMany({
        where: { userId: user.id, platform: { in: [INSTAGRAM_PLATFORM, "instagram_manual"] } },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
    ])
    const driver = (process.env.STORAGE_DRIVER || "local").toLowerCase()
    const publicMediaReady = driver === "r2" || driver === "blob"
    return Response.json({
      connected: Boolean(connection && connection.accountId),
      accountId: connection?.accountId || "",
      accountName: connection?.accountName || "",
      publicMediaReady,
      uploads,
    })
  })
}
