import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { revokeLocalConnection } from "@/lib/youtube/google"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    await revokeLocalConnection(prisma, user.id)
    return Response.json({
      ok: true,
      note: "Local tokens were deleted. If Google still lists Cleepsy, remove it at https://myaccount.google.com/permissions",
    })
  })
}
