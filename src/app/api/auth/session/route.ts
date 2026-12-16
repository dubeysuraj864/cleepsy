import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { hasValidInvite, INVITE_COOKIE, inviteRequired } from "@/lib/auth/invite"
import { devLoginEnabled, sessionUser } from "@/lib/auth/user"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const user = await sessionUser(request)
    const inviteNeeded = inviteRequired()
    const inviteOk = !inviteNeeded || hasValidInvite(request.cookies.get(INVITE_COOKIE)?.value)
    return Response.json({
      authenticated: Boolean(user),
      user,
      devLogin: devLoginEnabled(),
      inviteRequired: inviteNeeded,
      inviteVerified: inviteOk,
    })
  })
}
