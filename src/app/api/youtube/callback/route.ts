import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { QUOTA_COSTS } from "@/lib/constants"
import { prisma } from "@/lib/db"
import { requireEncryptionKey } from "@/lib/crypto/secret"
import { log } from "@/lib/log"
import { getSettings } from "@/lib/settings/store"
import { applyQuota, quotaDay } from "@/lib/youtube/policy"
import { googleCredentials, listMyChannels, oauthClient, revokeLocalConnection, saveTokens, setYoutubeChannel } from "@/lib/youtube/google"
import { verifyOauthState } from "@/lib/youtube/state"
import { appUrl } from "@/lib/auth/google-signin"

function backToPublishing(params: Record<string, string>) {
  const url = new URL("/publishing", appUrl())
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  const headers = new Headers({ location: url.toString() })
  headers.append("set-cookie", "cleepsy_oauth=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax")
  return new Response(null, { status: 303, headers })
}

/** Turns Google's errors into something a person can act on. */
function friendlyError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (/YouTube Data API v3 has not been used|youtube\.googleapis\.com.*disabled|accessNotConfigured/i.test(message)) {
    return "The YouTube Data API is turned off in your Google Cloud project. Enable \"YouTube Data API v3\" under APIs & Services → Library, wait a minute, then connect again."
  }
  if (/access_denied/i.test(message)) return "YouTube access wasn't granted. Connect again and allow the YouTube permissions."
  if (/invalid_grant/i.test(message)) return "That sign-in link expired. Connect again."
  return message.slice(0, 300) || "Connecting YouTube failed."
}

export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const key = requireEncryptionKey()
    const state = request.nextUrl.searchParams.get("state") || ""
    const cookie = request.cookies.get("cleepsy_oauth")?.value || ""
    if (!state || state !== cookie || !verifyOauthState(state, key)) {
      return backToPublishing({ youtube_error: "The YouTube sign-in didn't match this browser session. Connect again." })
    }
    // Google sends ?error= (and no code) when the person declines.
    const denied = request.nextUrl.searchParams.get("error")
    if (denied) return backToPublishing({ youtube_error: friendlyError(denied) })
    const code = request.nextUrl.searchParams.get("code")
    if (!code) return backToPublishing({ youtube_error: "Google didn't return a sign-in code. Connect again." })
    try {
      const { clientId, clientSecret } = await googleCredentials(prisma)
      const auth = oauthClient(clientId, clientSecret)
      const exchanged = await auth.getToken(code)
      await saveTokens(prisma, user.id, exchanged.tokens)
      const settings = await getSettings(prisma, user.id)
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
      const channels = await listMyChannels(prisma, user.id)
      const channel = channels[0]
      if (!channel) {
        await revokeLocalConnection(prisma, user.id).catch(() => undefined)
        return backToPublishing({ youtube_error: "This Google account has no YouTube channel. Create one on YouTube, then connect again." })
      }
      await setYoutubeChannel(prisma, user.id, channel)
      return backToPublishing({ connected: "1" })
    } catch (error) {
      // Don't keep a half-finished connection (tokens saved, no channel).
      await revokeLocalConnection(prisma, user.id).catch(() => undefined)
      log("warn", "youtube connect failed", { message: error instanceof Error ? error.message : String(error) })
      return backToPublishing({ youtube_error: friendlyError(error) })
    }
  })
}
