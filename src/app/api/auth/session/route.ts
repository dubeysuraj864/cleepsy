import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { devLoginEnabled, sessionUser } from "@/lib/auth/user"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const user = await sessionUser(request)
    return Response.json({
      authenticated: Boolean(user),
      user,
      devLogin: devLoginEnabled(),
      inviteRequired: false,
      inviteVerified: true,
    })
  })
}
