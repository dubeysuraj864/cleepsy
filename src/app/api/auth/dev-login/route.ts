import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { isDirectLocalRequest, isHttps } from "@/lib/auth/gate"
import { hasValidInvite, INVITE_COOKIE } from "@/lib/auth/invite"
import { loginLimiter } from "@/lib/auth/rate-limit"
import { sessionCookie, signSession } from "@/lib/auth/session"
import { devLoginEnabled, upsertSignedInUser } from "@/lib/auth/user"
import { clientIp } from "@/lib/auth/gate"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"

/** Local development only (AUTH_DEV_LOGIN=true, never in production): sign in with just an email. */
export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    // Email-only sign-in is for this machine only, never through a tunnel, proxy or LAN address.
    if (!devLoginEnabled() || !isDirectLocalRequest(request.headers)) throw new HttpError(404, "Not found.")
    if (!hasValidInvite(request.cookies.get(INVITE_COOKIE)?.value)) {
      throw new HttpError(403, "Enter a valid invite code first.")
    }
    const wait = loginLimiter().hit(clientIp(request.headers))
    if (wait > 0) throw new HttpError(429, `Too many attempts. Try again in ${wait}s.`)
    const body = await readJson<{ email?: unknown }>(request)
    const email = typeof body.email === "string" ? body.email.trim().slice(0, 200) : ""
    const user = await upsertSignedInUser(prisma, { email, name: email.split("@")[0] })
    const cookie = sessionCookie(signSession(process.env.SESSION_SECRET || "", user.id), isHttps(request.headers, request.nextUrl.protocol))
    return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie } })
  })
}
