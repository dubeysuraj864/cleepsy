import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { appUrl, googleProfileFromCode, readSignInState, SIGNIN_STATE_COOKIE } from "@/lib/auth/google-signin"
import { isHttps } from "@/lib/auth/gate"
import { hasValidInvite, INVITE_COOKIE } from "@/lib/auth/invite"
import { sessionCookie, signSession } from "@/lib/auth/session"
import { upsertSignedInUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { log } from "@/lib/log"

// Redirect to APP_URL, not request.url: Next may rebuild the latter as localhost,
// and a cookie set for 127.0.0.1 (or the real domain) would not be sent there.
function toLogin(error: string) {
  const url = new URL("/login", appUrl())
  url.searchParams.set("error", error)
  return new Response(null, {
    status: 303,
    headers: {
      location: url.toString(),
      "set-cookie": `${SIGNIN_STATE_COOKIE}=; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=0`,
    },
  })
}

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    if (!hasValidInvite(request.cookies.get(INVITE_COOKIE)?.value)) return toLogin("invite-required")
    const secret = process.env.SESSION_SECRET || ""
    const params = request.nextUrl.searchParams
    if (params.get("error")) return toLogin("google-cancelled")
    const stateParam = params.get("state") || ""
    const cookie = request.cookies.get(SIGNIN_STATE_COOKIE)?.value || ""
    const state = stateParam && stateParam === cookie ? readSignInState(stateParam, secret) : null
    if (!state) return toLogin("state-mismatch")
    const code = params.get("code")
    if (!code) return toLogin("no-code")
    try {
      const profile = await googleProfileFromCode(prisma, code)
      const user = await upsertSignedInUser(prisma, profile)
      const headers = new Headers({ location: new URL(state.next, appUrl()).toString() })
      headers.append("set-cookie", sessionCookie(signSession(secret, user.id), isHttps(request.headers, request.nextUrl.protocol)))
      headers.append("set-cookie", `${SIGNIN_STATE_COOKIE}=; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=0`)
      return new Response(null, { status: 303, headers })
    } catch (error) {
      log("warn", "google sign-in failed", { message: error instanceof Error ? error.message : String(error) })
      return toLogin("google-failed")
    }
  })
}
