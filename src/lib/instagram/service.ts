import type { PrismaClient } from "@prisma/client"

import { decryptString, encryptString, requireEncryptionKey } from "../crypto/secret"

export const INSTAGRAM_PLATFORM = "instagram"
const FB_GRAPH_API_BASE = "https://graph.facebook.com/v21.0"
const IG_GRAPH_API_BASE = "https://graph.instagram.com/v21.0"

function graphBaseForToken(accessToken: string): string {
  // Direct Instagram Login tokens start with "IG" and use graph.instagram.com.
  return accessToken.trim().startsWith("IG") ? IG_GRAPH_API_BASE : FB_GRAPH_API_BASE
}

export type InstagramConnectionInfo = {
  connected: boolean
  accountId: string
  accountName: string
}

export function instagramConnection(db: PrismaClient, userId: string) {
  return db.platformConnection.findUnique({
    where: { userId_platform: { userId, platform: INSTAGRAM_PLATFORM } },
  })
}

export async function saveInstagramConnection(
  db: PrismaClient,
  userId: string,
  input: { accountId: string; accountName: string; accessToken: string },
) {
  const key = requireEncryptionKey()
  const accessTokenEnc = encryptString(input.accessToken.trim(), key)
  return db.platformConnection.upsert({
    where: { userId_platform: { userId, platform: INSTAGRAM_PLATFORM } },
    create: {
      userId,
      platform: INSTAGRAM_PLATFORM,
      accountId: input.accountId.trim(),
      accountName: input.accountName.trim(),
      accessTokenEnc,
      refreshTokenEnc: "",
      expiryEpochMs: "0",
      scope: "instagram_basic,instagram_content_publish",
      tokenType: "Bearer",
    },
    update: {
      accountId: input.accountId.trim(),
      accountName: input.accountName.trim(),
      accessTokenEnc,
      scope: "instagram_basic,instagram_content_publish",
      tokenType: "Bearer",
    },
  })
}

export async function disconnectInstagram(db: PrismaClient, userId: string) {
  await db.platformConnection.deleteMany({
    where: { userId, platform: INSTAGRAM_PLATFORM },
  })
}

export async function getInstagramCredentials(db: PrismaClient, userId: string) {
  const row = await instagramConnection(db, userId)
  if (!row || !row.accountId) return null
  const key = requireEncryptionKey()
  return {
    accountId: row.accountId,
    accountName: row.accountName,
    accessToken: decryptString(row.accessTokenEnc, key),
  }
}

export async function verifyInstagramAccount(input: {
  accountId: string
  accessToken: string
}): Promise<{ id: string; username: string; name: string }> {
  const base = graphBaseForToken(input.accessToken)
  const target = base === IG_GRAPH_API_BASE ? "me" : encodeURIComponent(input.accountId)
  const fields = base === IG_GRAPH_API_BASE ? "id,username,name" : "id,username,name"
  const url = `${base}/${target}?fields=${fields}&access_token=${encodeURIComponent(input.accessToken)}`
  const res = await fetch(url, { cache: "no-store" })
  const data = (await res.json().catch(() => ({}))) as {
    id?: string
    username?: string
    name?: string
    error?: { message?: string }
  }
  if (!res.ok || !data.id) {
    throw new Error(data.error?.message || "Could not verify Instagram account with Meta Graph API.")
  }
  return {
    id: data.id,
    username: data.username || "",
    name: data.name || data.username || input.accountId,
  }
}

/** Builds an Instagram-friendly caption (max 2,200 chars, max 30 hashtags). */
export function formatInstagramCaption(title: string, description: string, hashtags: string[]): string {
  const cleanTitle = title.trim()
  const cleanDesc = description.trim()
  const cleanTags = Array.from(
    new Set(
      hashtags
        .map((tag) => tag.trim())
        .filter(Boolean)
        .map((tag) => (tag.startsWith("#") ? tag : `#${tag.replace(/^#+/, "")}`)),
    ),
  )
    .filter((tag) => tag.toLowerCase() !== "#shorts")
    .slice(0, 30)

  const parts: string[] = []
  if (cleanTitle) parts.push(cleanTitle)
  if (cleanDesc) parts.push(cleanDesc)
  if (cleanTags.length > 0) parts.push(cleanTags.join(" "))
  return parts.join("\n\n").slice(0, 2200)
}

/**
 * Publishes a Reel to Instagram using Meta's official two-step Graph API flow:
 * 1. Create a REELS media container with a publicly accessible `video_url`.
 * 2. Poll container `status_code` until `FINISHED`.
 * 3. Call `media_publish` to publish the Reel.
 */
export async function publishInstagramReel(input: {
  accountId: string
  accessToken: string
  videoUrl: string
  caption: string
  shareToFeed?: boolean
  pollIntervalMs?: number
  maxPolls?: number
}): Promise<{ mediaId: string }> {
  const base = graphBaseForToken(input.accessToken)
  const createParams = new URLSearchParams({
    media_type: "REELS",
    video_url: input.videoUrl,
    caption: input.caption.slice(0, 2200),
    share_to_feed: input.shareToFeed === false ? "false" : "true",
    access_token: input.accessToken,
  })
  const createRes = await fetch(`${base}/${encodeURIComponent(input.accountId)}/media`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: createParams.toString(),
  })
  const createData = (await createRes.json().catch(() => ({}))) as {
    id?: string
    error?: { message?: string }
  }
  if (!createRes.ok || !createData.id) {
    throw new Error(createData.error?.message || "Instagram rejected the Reel media container.")
  }

  const containerId = createData.id
  const pollInterval = input.pollIntervalMs ?? 5_000
  const maxPolls = input.maxPolls ?? 36

  for (let i = 0; i < maxPolls; i++) {
    await new Promise((resolve) => setTimeout(resolve, pollInterval))
    const statusUrl = `${base}/${encodeURIComponent(containerId)}?fields=status_code,status&access_token=${encodeURIComponent(input.accessToken)}`
    const statusRes = await fetch(statusUrl, { cache: "no-store" })
    const statusData = (await statusRes.json().catch(() => ({}))) as {
      status_code?: string
      status?: string
      error?: { message?: string }
    }
    if (!statusRes.ok) {
      throw new Error(statusData.error?.message || "Failed checking Instagram Reel processing status.")
    }
    if (statusData.status_code === "FINISHED") break
    if (statusData.status_code === "ERROR" || statusData.status_code === "EXPIRED") {
      throw new Error(`Instagram Reel processing failed (${statusData.status_code}).`)
    }
  }

  const publishParams = new URLSearchParams({
    creation_id: containerId,
    access_token: input.accessToken,
  })
  const publishRes = await fetch(`${base}/${encodeURIComponent(input.accountId)}/media_publish`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: publishParams.toString(),
  })
  const publishData = (await publishRes.json().catch(() => ({}))) as {
    id?: string
    error?: { message?: string }
  }
  if (!publishRes.ok || !publishData.id) {
    throw new Error(publishData.error?.message || "Instagram failed to publish the Reel.")
  }

  return { mediaId: publishData.id }
}
