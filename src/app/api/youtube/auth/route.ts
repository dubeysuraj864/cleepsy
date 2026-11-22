import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { YOUTUBE_SCOPES } from "@/lib/constants"
import { prisma } from "@/lib/db"
import { requireEncryptionKey } from "@/lib/crypto/secret"
import { googleCredentials, oauthClient } from "@/lib/youtube/google"
import { createOauthState } from "@/lib/youtube/state"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const key = requireEncryptionKey()
    const { clientId, clientSecret } = await googleCredentials(prisma)
    const state = createOauthState(key)
    const url = oauthClient(clientId, clientSecret).generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: YOUTUBE_SCOPES,
      state,
    })
    const response = Response.json({ url })
    response.headers.append(
      "set-cookie",
      `shortbay_oauth=${state}; HttpOnly; Path=/; Max-Age=600; SameSite=Lax`,
    )
    return response
  })
}
