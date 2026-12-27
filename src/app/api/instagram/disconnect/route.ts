import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { disconnectInstagram } from "@/lib/instagram/service"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    await disconnectInstagram(prisma, user.id)
    return Response.json({ ok: true })
  })
}
