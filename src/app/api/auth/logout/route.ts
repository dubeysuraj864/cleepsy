import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { SESSION_COOKIE } from "@/lib/auth/session"

export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    return Response.json(
      { ok: true },
      { headers: { "Set-Cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` } },
    )
  })
}
