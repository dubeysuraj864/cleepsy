import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { googleCredentials, resolveDriveConnection, revokeLocalConnection } from "@/lib/youtube/google"

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const conn = await resolveDriveConnection(prisma, user.id)
    let oauthReady = false
    try {
      await googleCredentials(prisma)
      oauthReady = true
    } catch {
      oauthReady = false
    }
    return Response.json({
      connected: Boolean(conn),
      accountName: conn?.row.accountName || "",
      source: conn?.platform || null,
      oauthReady,
    })
  })
}

export async function DELETE(request: NextRequest) {
  return withUser(request, async (user) => {
    await revokeLocalConnection(prisma, user.id, "google_drive")
    return Response.json({ ok: true })
  })
}
