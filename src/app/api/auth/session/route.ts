import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { authEnv, authEnabled, hasValidSession, SESSION_COOKIE } from "@/lib/auth/gate"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const env = authEnv()
    const enabled = authEnabled(env)
    const authenticated = enabled && hasValidSession(request.cookies.get(SESSION_COOKIE)?.value, env)
    return Response.json({ enabled, authenticated })
  })
}
