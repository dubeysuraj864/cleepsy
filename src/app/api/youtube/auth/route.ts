import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { DRIVE_SCOPES, YOUTUBE_SCOPES } from "@/lib/constants"
import { prisma } from "@/lib/db"
import { requireEncryptionKey } from "@/lib/crypto/secret"
import { googleCredentials, oauthClient } from "@/lib/youtube/google"
import { createOauthState } from "@/lib/youtube/state"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const key = requireEncryptionKey()
    const { clientId, clientSecret } = await googleCredentials(prisma)
    const scopeParam = request.nextUrl.searchParams.get("scope")
    const mode = scopeParam === "drive" ? "drive" : "youtube"
    const next = request.nextUrl.searchParams.get("next") || (mode === "drive" ? "/create" : "/publishing")
    const state = createOauthState(key, { mode, next })
    const url = oauthClient(clientId, clientSecret).generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: mode === "drive" ? DRIVE_SCOPES : YOUTUBE_SCOPES,
      state,
    })
    const response = Response.json({ url })
    response.headers.append(
      "set-cookie",
      `cleepsy_oauth=${state}; HttpOnly; Path=/; Max-Age=600; SameSite=Lax`,
    )
    return response
  })
}
