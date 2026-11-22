import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { QUOTA_COSTS } from "@/lib/constants"
import { prisma } from "@/lib/db"
import { requireEncryptionKey } from "@/lib/crypto/secret"
import { HttpError } from "@/lib/http"
import { getSettings } from "@/lib/settings/store"
import { applyQuota, quotaDay } from "@/lib/youtube/policy"
import { googleCredentials, listMyChannels, oauthClient, saveTokens } from "@/lib/youtube/google"
import { verifyOauthState } from "@/lib/youtube/state"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const key = requireEncryptionKey()
    const state = request.nextUrl.searchParams.get("state") || ""
    const cookie = request.cookies.get("shortbay_oauth")?.value || ""
    if (!state || state !== cookie || !verifyOauthState(state, key)) {
      throw new HttpError(400, "The YouTube sign-in state did not match. Start the connection again.")
    }
    const code = request.nextUrl.searchParams.get("code")
    if (!code) throw new HttpError(400, "Google did not return a code.")
    const error = request.nextUrl.searchParams.get("error")
    if (error) throw new HttpError(400, `Google returned ${error}.`)
    const { clientId, clientSecret } = await googleCredentials(prisma)
    const auth = oauthClient(clientId, clientSecret)
    const exchanged = await auth.getToken(code)
    await saveTokens(prisma, exchanged.tokens)
    const settings = await getSettings(prisma)
    const quota = applyQuota(
      { day: settings.quotaDay, used: settings.quotaUnitsUsed, limit: settings.quotaLimit },
      quotaDay(new Date()),
      QUOTA_COSTS.channelsList,
    )
    if (quota.ok) {
      await prisma.appSetting.update({
        where: { id: "default" },
        data: { quotaDay: quota.day, quotaUnitsUsed: quota.used },
      })
    }
    const channels = await listMyChannels(prisma)
    const channel = channels[0]
    if (channel) {
      await prisma.appSetting.update({
        where: { id: "default" },
        data: { youtubeChannelId: channel.id, youtubeChannelTitle: channel.title },
      })
    }
    const headers = new Headers({ location: new URL("/publishing?connected=1", request.url).toString() })
    headers.append("set-cookie", "shortbay_oauth=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax")
    return new Response(null, { status: 303, headers })
  })
}
