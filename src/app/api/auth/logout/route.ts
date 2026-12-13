import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { clearSessionCookie } from "@/lib/auth/session"

export async function POST(request: NextRequest) {
  return withApi(request, async () => Response.json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie() } }))
}
