import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { getSettings } from "@/lib/settings/store"
import { revokeLocalConnection } from "@/lib/youtube/google"

export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    await getSettings(prisma)
    await revokeLocalConnection(prisma)
    return Response.json({
      ok: true,
      note: "Local tokens were deleted. If Google still lists Shortbay, remove it at https://myaccount.google.com/permissions",
    })
  })
}
