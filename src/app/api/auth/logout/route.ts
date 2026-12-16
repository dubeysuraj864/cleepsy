import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { clearInviteCookie } from "@/lib/auth/invite"
import { clearSessionCookie } from "@/lib/auth/session"

export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    const headers = new Headers()
    headers.append("set-cookie", clearSessionCookie())
    headers.append("set-cookie", clearInviteCookie())
    return Response.json({ ok: true }, { headers })
  })
}
