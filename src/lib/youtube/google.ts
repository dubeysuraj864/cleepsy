import { createReadStream } from "node:fs"

import { google } from "googleapis"

import { YOUTUBE_SCOPES } from "../constants"
import { decryptString, encryptString, requireEncryptionKey } from "../crypto/secret"
import type { PrismaClient } from "@prisma/client"
import { getSettings } from "../settings/store"
import type { InsertVideoInput, YoutubeClient } from "./service"

export function redirectUri() {
  return process.env.GOOGLE_REDIRECT_URI || `http://127.0.0.1:${process.env.APP_PORT || 43123}/api/youtube/callback`
}

export async function googleCredentials(db: PrismaClient) {
  const settings = await getSettings(db)
  const clientId = process.env.GOOGLE_CLIENT_ID || settings.googleClientId
  let clientSecret = process.env.GOOGLE_CLIENT_SECRET || ""
  if (!clientSecret && settings.googleClientSecretEnc) {
    clientSecret = decryptString(settings.googleClientSecretEnc, requireEncryptionKey())
  }
  if (!clientId || !clientSecret) {
    throw new Error("Add your Google OAuth client id and secret in Settings or .env.local.")
  }
  return { clientId, clientSecret, settings }
}

export function oauthClient(clientId: string, clientSecret: string) {
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri())
}

export async function saveTokens(
  db: PrismaClient,
  tokens: { access_token?: string | null; refresh_token?: string | null; expiry_date?: number | null; scope?: string | null; token_type?: string | null },
) {
  const key = requireEncryptionKey()
  const current = await db.oauthToken.findUnique({ where: { id: "default" } })
  const access = tokens.access_token || (current ? decryptString(current.accessTokenEnc, key) : "")
  const refresh =
    tokens.refresh_token || (current?.refreshTokenEnc ? decryptString(current.refreshTokenEnc, key) : "")
  if (!access) throw new Error("Google did not return an access token.")
  await db.oauthToken.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      accessTokenEnc: encryptString(access, key),
      refreshTokenEnc: refresh ? encryptString(refresh, key) : "",
      expiryEpochMs: String(tokens.expiry_date ?? 0),
      scope: tokens.scope || YOUTUBE_SCOPES.join(" "),
      tokenType: tokens.token_type || "Bearer",
    },
    update: {
      accessTokenEnc: encryptString(access, key),
      refreshTokenEnc: refresh ? encryptString(refresh, key) : "",
      expiryEpochMs: String(tokens.expiry_date ?? current?.expiryEpochMs ?? 0),
      scope: tokens.scope || current?.scope || "",
      tokenType: tokens.token_type || "Bearer",
    },
  })
}

export async function authorizedClient(db: PrismaClient) {
  const { clientId, clientSecret } = await googleCredentials(db)
  const row = await db.oauthToken.findUnique({ where: { id: "default" } })
  if (!row) throw new Error("YouTube is not connected.")
  const key = requireEncryptionKey()
  const auth = oauthClient(clientId, clientSecret)
  auth.setCredentials({
    access_token: decryptString(row.accessTokenEnc, key),
    refresh_token: row.refreshTokenEnc ? decryptString(row.refreshTokenEnc, key) : undefined,
    expiry_date: Number(row.expiryEpochMs || 0),
    token_type: row.tokenType,
    scope: row.scope,
  })
  auth.on("tokens", (tokens) => {
    void saveTokens(db, tokens).catch(() => {
      /* refreshed tokens are persisted on the next successful call path */
    })
  })
  return auth
}

export async function youtubeApi(db: PrismaClient): Promise<YoutubeClient> {
  const auth = await authorizedClient(db)
  const youtube = google.youtube({ version: "v3", auth })
  return {
    async insertVideo(input: InsertVideoInput) {
      const response = await youtube.videos.insert({
        part: ["snippet", "status"],
        requestBody: {
          snippet: {
            title: input.title,
            description: input.description,
            tags: input.tags,
            categoryId: input.categoryId || "20",
          },
          status: {
            privacyStatus: input.privacy,
            publishAt: input.publishAt || undefined,
            selfDeclaredMadeForKids: false,
          },
        },
        media: { body: createReadStream(input.filePath) },
      })
      const videoId = response.data.id
      if (!videoId) throw new Error("YouTube did not return a video id.")
      return { videoId }
    },
    async findExistingByMarker(marker: string) {
      const response = await youtube.search.list({
        part: ["id", "snippet"],
        forMine: true,
        q: marker,
        type: ["video"],
        maxResults: 5,
      })
      const found = response.data.items?.find((item) => item.id?.videoId && (item.snippet?.description || "").includes(marker))
      return found?.id?.videoId || null
    },
  }
}

export async function listMyChannels(db: PrismaClient) {
  const auth = await authorizedClient(db)
  const youtube = google.youtube({ version: "v3", auth })
  const response = await youtube.channels.list({ part: ["snippet"], mine: true, maxResults: 10 })
  return (response.data.items ?? []).map((item) => ({
    id: item.id || "",
    title: item.snippet?.title || "YouTube channel",
  })).filter((item) => item.id)
}

export async function revokeLocalConnection(db: PrismaClient) {
  const row = await db.oauthToken.findUnique({ where: { id: "default" } })
  if (row) {
    try {
      const key = requireEncryptionKey()
      const token = row.refreshTokenEnc
        ? decryptString(row.refreshTokenEnc, key)
        : decryptString(row.accessTokenEnc, key)
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
      })
    } catch {
      /* local disconnect still proceeds */
    }
  }
  await db.oauthToken.deleteMany({ where: { id: "default" } })
  await db.appSetting.update({
    where: { id: "default" },
    data: { youtubeChannelId: "", youtubeChannelTitle: "" },
  }).catch(() => undefined)
}
