import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { appUrl, createSignInState, googleSignInUrl, SIGNIN_STATE_COOKIE } from "@/lib/auth/google-signin"
import { isHttps } from "@/lib/auth/gate"
import { hasValidInvite, INVITE_COOKIE } from "@/lib/auth/invite"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"

/** Starts "Continue with Google": redirects to Google's account chooser. */
export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    if (!hasValidInvite(request.cookies.get(INVITE_COOKIE)?.value)) {
      return Response.redirect(`${appUrl()}/login?error=invite-required`, 303)
    }
    const secret = process.env.SESSION_SECRET || ""
    if (secret.length < 16) throw new HttpError(503, "SESSION_SECRET is missing. Set it in .env.local.")
    const state = createSignInState(secret, request.nextUrl.searchParams.get("next") || "/")
    let url: string
    try {
      url = await googleSignInUrl(prisma, state)
    } catch {
      return Response.redirect(`${appUrl()}/login?error=google-not-configured`, 303)
    }
    const secure = isHttps(request.headers, request.nextUrl.protocol) ? "; Secure" : ""
    return new Response(null, {
      status: 303,
      headers: {
        location: url,
        "set-cookie": `${SIGNIN_STATE_COOKIE}=${state}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=600${secure}`,
      },
    })
  })
}
