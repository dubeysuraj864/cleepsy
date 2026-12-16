import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { clientIp, isHttps } from "@/lib/auth/gate"
import {
  configuredInviteCode,
  inviteCookie,
  inviteRequired,
  signInviteToken,
  verifyInviteCode,
} from "@/lib/auth/invite"
import { inviteLimiter } from "@/lib/auth/rate-limit"
import { HttpError, jsonError, readJson } from "@/lib/http"

/** Verifies an invite code and issues a signed HttpOnly cookie before showing Google sign-in. */
export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    if (!inviteRequired()) return Response.json({ ok: true })
    const secret = process.env.SESSION_SECRET || ""
    if (secret.length < 16) throw new HttpError(503, "SESSION_SECRET is missing. Set it in .env.local.")

    const ip = clientIp(request.headers)
    const limiter = inviteLimiter()
    const wait = limiter.hit(ip)
    if (wait > 0) {
      return Response.json(
        { error: `Too many attempts. Try again in ${wait}s.` },
        { status: 429, headers: { "Retry-After": String(wait) } },
      )
    }

    const body = await readJson<{ code?: unknown }>(request)
    const given = typeof body.code === "string" ? body.code.slice(0, 64) : ""
    const expected = configuredInviteCode()
    if (!verifyInviteCode(given, expected)) {
      return jsonError(403, "Invalid invite code.")
    }

    limiter.reset(ip)
    const token = signInviteToken(secret, expected)
    const cookie = inviteCookie(token, isHttps(request.headers, request.nextUrl.protocol))
    return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie } })
  })
}
