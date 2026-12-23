import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { appUrl, createSignInState, googleSignInUrl, SIGNIN_STATE_COOKIE } from "@/lib/auth/google-signin"
import { isHttps } from "@/lib/auth/gate"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { log } from "@/lib/log"
import { MissingGoogleCredentialsError } from "@/lib/youtube/google"

/** Starts "Continue with Google": redirects to Google's account chooser. */
export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const secret = process.env.SESSION_SECRET || ""
    if (secret.length < 16) throw new HttpError(503, "SESSION_SECRET is missing. Set it in .env.local.")
    const state = createSignInState(secret, request.nextUrl.searchParams.get("next") || "/")
    let url: string
    try {
      url = await googleSignInUrl(prisma, state)
    } catch (error) {
      log("warn", "google sign-in failed to start", {
        message: error instanceof Error ? error.message : String(error),
      })
      const code = error instanceof MissingGoogleCredentialsError ? "google-not-configured" : "google-unavailable"
      return Response.redirect(`${appUrl()}/login?error=${code}`, 303)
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
