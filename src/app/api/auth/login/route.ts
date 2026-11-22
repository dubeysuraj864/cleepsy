import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { authEnv, authEnabled, clientIp, isHttps } from "@/lib/auth/gate"
import { verifyPassword } from "@/lib/auth/password"
import { loginLimiter } from "@/lib/auth/rate-limit"
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from "@/lib/auth/session"
import { HttpError, readJson } from "@/lib/http"
import { log } from "@/lib/log"

export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    const env = authEnv()
    if (!authEnabled(env)) throw new HttpError(400, "No password is set. Run npm run set-password.")
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 16) {
      throw new HttpError(503, "SESSION_SECRET is missing. Run npm run set-password.")
    }
    const ip = clientIp(request.headers)
    const wait = loginLimiter().hit(ip)
    if (wait > 0) {
      return Response.json(
        { error: `Too many attempts. Try again in ${wait}s.` },
        { status: 429, headers: { "Retry-After": String(wait) } },
      )
    }
    const body = await readJson<{ password?: unknown }>(request)
    const password = typeof body.password === "string" ? body.password : ""
    if (!password || password.length > 1024 || !verifyPassword(password, env.APP_PASSWORD_HASH)) {
      log("warn", "login failed", { ip })
      throw new HttpError(401, "Wrong password.")
    }
    loginLimiter().reset(ip)
    const token = signSession(env.SESSION_SECRET)
    const cookie = [
      `${SESSION_COOKIE}=${token}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${SESSION_TTL_SECONDS}`,
      isHttps(request.headers, request.nextUrl.protocol) ? "Secure" : "",
    ]
      .filter(Boolean)
      .join("; ")
    return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie } })
  })
}
