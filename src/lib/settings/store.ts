import type { PrismaClient } from "@prisma/client"

import { encryptString } from "../crypto/secret"
import { PermanentError } from "../http"

const PRESETS = ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow"]

export async function getSettings(db: PrismaClient) {
  const existing = await db.appSetting.findUnique({ where: { id: "default" } })
  if (existing) return existing
  // Several requests can hit a fresh database at once; upsert avoids the
  // "Unique constraint failed on the fields: (id)" race on first load.
  try {
    return await db.appSetting.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} })
  } catch (error) {
    if ((error as { code?: string })?.code !== "P2002") throw error
    return db.appSetting.findUniqueOrThrow({ where: { id: "default" } })
  }
}

function loopbackUrl(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new PermanentError("Ollama URL must be a localhost address.")
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new PermanentError("Ollama URL must be http or https.")
  }
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    throw new PermanentError("Ollama must stay on localhost.")
  }
  return url.toString().replace(/\/$/, "")
}

function hhmm(value: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) throw new PermanentError("Schedule time must look like 18:00.")
  const h = Math.min(23, Number(match[1]))
  const m = Math.min(59, Number(match[2]))
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

export function publicSettings(row: Awaited<ReturnType<typeof getSettings>>) {
  return {
    ollamaModel: row.ollamaModel,
    ollamaBaseUrl: row.ollamaBaseUrl,
    whisperModelPath: row.whisperModelPath,
    whisperBinaryPath: row.whisperBinaryPath,
    whisperThreads: row.whisperThreads,
    ffmpegCrf: row.ffmpegCrf,
    ffmpegPreset: row.ffmpegPreset,
    videoEncoder: row.videoEncoder,
    cropMode: row.cropMode,
    maxFfmpegConcurrency: row.maxFfmpegConcurrency,
    storageDir: row.storageDir,
    deleteSourcesAfterSuccess: row.deleteSourcesAfterSuccess,
    diskWarnThresholdGb: row.diskWarnThresholdGb,
    clipsPerVideo: row.clipsPerVideo,
    minDurationSec: row.minDurationSec,
    maxDurationSec: row.maxDurationSec,
    subtitlesEnabled: row.subtitlesEnabled,
    autoMetadata: row.autoMetadata,
    publishFrequency: row.publishFrequency,
    scheduleTime: row.scheduleTime,
    defaultPrivacy: row.defaultPrivacy,
    manualReview: row.manualReview,
    allowUnattendedPublic: row.allowUnattendedPublic,
    unattendedPublicConfirmedAt: row.unattendedPublicConfirmedAt,
    hasConfirmedFirstPublic: row.hasConfirmedFirstPublic,
    googleClientId: row.googleClientId,
    googleClientSecretSet: Boolean(row.googleClientSecretEnc || process.env.GOOGLE_CLIENT_SECRET),
    youtubeChannelId: row.youtubeChannelId,
    youtubeChannelTitle: row.youtubeChannelTitle,
    youtubeCategoryId: row.youtubeCategoryId,
    quotaUnitsUsed: row.quotaUnitsUsed,
    quotaDay: row.quotaDay,
    quotaLimit: row.quotaLimit,
    envClientIdSet: Boolean(process.env.GOOGLE_CLIENT_ID),
  }
}

export async function updateSettings(db: PrismaClient, patch: Record<string, unknown>) {
  const current = await getSettings(db)
  const data: Record<string, unknown> = {}
  const num = (key: string, min: number, max: number) => {
    if (patch[key] === undefined) return
    const value = Number(patch[key])
    if (!Number.isFinite(value)) throw new PermanentError(`${key} must be a number.`)
    data[key] = Math.min(max, Math.max(min, Math.round(value)))
  }
  const bool = (key: string) => {
    if (patch[key] === undefined) return
    data[key] = Boolean(patch[key])
  }
  const text = (key: string, maxLen: number) => {
    if (patch[key] === undefined) return
    data[key] = String(patch[key] ?? "").trim().slice(0, maxLen)
  }

  text("ollamaModel", 80)
  if (patch.ollamaBaseUrl !== undefined) data.ollamaBaseUrl = loopbackUrl(String(patch.ollamaBaseUrl))
  text("whisperModelPath", 400)
  text("whisperBinaryPath", 400)
  num("whisperThreads", 1, 8)
  num("ffmpegCrf", 18, 32)
  if (patch.ffmpegPreset !== undefined) {
    const preset = String(patch.ffmpegPreset)
    if (!PRESETS.includes(preset)) throw new PermanentError("Unknown FFmpeg preset.")
    data.ffmpegPreset = preset
  }
  if (patch.videoEncoder !== undefined) {
    const encoder = String(patch.videoEncoder)
    if (!["auto", "libx264", "h264_videotoolbox"].includes(encoder)) {
      throw new PermanentError("Encoder must be auto, libx264, or h264_videotoolbox.")
    }
    data.videoEncoder = encoder
  }
  if (patch.cropMode !== undefined) {
    const mode = String(patch.cropMode)
    if (!["center", "blur", "smart"].includes(mode)) throw new PermanentError("Unknown crop mode.")
    data.cropMode = mode
  }
  num("maxFfmpegConcurrency", 1, 1)
  if (patch.storageDir !== undefined) {
    const dir = String(patch.storageDir).trim()
    if (dir === "/" || dir === "") data.storageDir = ""
    else data.storageDir = dir.slice(0, 400)
  }
  bool("deleteSourcesAfterSuccess")
  num("diskWarnThresholdGb", 1, 200)
  num("clipsPerVideo", 3, 10)
  num("minDurationSec", 5, 60)
  num("maxDurationSec", 6, 90)
  bool("subtitlesEnabled")
  bool("autoMetadata")
  if (patch.publishFrequency !== undefined) {
    const frequency = String(patch.publishFrequency)
    if (!["manual", "daily", "after_approval"].includes(frequency)) {
      throw new PermanentError("Unknown publishing frequency.")
    }
    data.publishFrequency = frequency
  }
  if (patch.scheduleTime !== undefined) data.scheduleTime = hhmm(String(patch.scheduleTime))
  if (patch.defaultPrivacy !== undefined) {
    const privacy = String(patch.defaultPrivacy)
    if (!["private", "unlisted", "public"].includes(privacy)) throw new PermanentError("Unknown privacy.")
    data.defaultPrivacy = privacy
  }
  bool("manualReview")
  if (patch.allowUnattendedPublic !== undefined) {
    const enabled = Boolean(patch.allowUnattendedPublic)
    if (enabled && !patch.confirmUnattendedPublic && !current.allowUnattendedPublic) {
      throw new PermanentError("Confirm unattended public publishing before turning it on.")
    }
    data.allowUnattendedPublic = enabled
    if (enabled && !current.unattendedPublicConfirmedAt) data.unattendedPublicConfirmedAt = new Date()
    if (!enabled) data.unattendedPublicConfirmedAt = null
  }
  text("googleClientId", 200)
  text("youtubeCategoryId", 8)
  if (typeof patch.googleClientSecret === "string" && patch.googleClientSecret.trim()) {
    const key = process.env.TOKEN_ENCRYPTION_KEY || ""
    if (key.length < 16) throw new PermanentError("Set TOKEN_ENCRYPTION_KEY before saving a client secret.")
    data.googleClientSecretEnc = encryptString(patch.googleClientSecret.trim(), key)
  }
  if (patch.clearGoogleClientSecret === true) data.googleClientSecretEnc = ""

  const min = Number(data.minDurationSec ?? current.minDurationSec)
  const max = Number(data.maxDurationSec ?? current.maxDurationSec)
  if (min >= max) throw new PermanentError("Minimum duration must be shorter than the maximum.")

  return db.appSetting.update({ where: { id: "default" }, data })
}
