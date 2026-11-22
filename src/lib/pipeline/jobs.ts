import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { mkdir, rm, stat } from "node:fs/promises"
import path from "node:path"

import type { Job, PrismaClient } from "@prisma/client"

import { clipMarker } from "../constants"
import { buildAudioExtractArgs, resolveEncoder, type CropMode } from "../ffmpeg/commands"
import { runChecked, runCommand } from "../ffmpeg/exec"
import { probeFile } from "../ffmpeg/probe"
import { renderShort } from "../ffmpeg/render"
import { detectScenes, measureRmsDb } from "../ffmpeg/signals"
import { detectHighlights } from "../highlights/detect"
import type { Segment } from "../highlights/types"
import { PermanentError } from "../http"
import {
  assertSafeYtDlpArgs,
  buildLiveRecordArgs,
  buildLiveStatusArgs,
  buildYtDlpArgs,
  downloadFailureMessage,
  liveRecordMinutes,
} from "../import/ytdlp"
import { log } from "../log"
import { listOllamaModels, ollamaModel } from "../ollama/client"
import { enqueueJob, updateJobProgress } from "../queue/store"
import { cleanTemp, diskStatus, ensureStorage, removeIfInside, resolveStorageDir } from "../storage/disk"
import { getSettings } from "../settings/store"
import { resolveWhisperBinary, resolveWhisperModel, transcribeWav } from "../whisper/whisper"
import {
  assertPublicAllowed,
  clipIdempotencyKey,
  nextOccurrence,
  normalizePrivacy,
  quotaDay,
  youtubePublishPlan,
} from "../youtube/policy"
import { performUpload, type YoutubeClient } from "../youtube/service"

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash("sha256")
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath)
    stream.on("data", (chunk) => hash.update(chunk))
    stream.on("error", reject)
    stream.on("end", () => resolve())
  })
  return hash.digest("hex")
}

function storageFor(settings: { storageDir: string }) {
  return ensureStorage(resolveStorageDir(settings.storageDir, process.env.STORAGE_DIR))
}

export async function runImport(db: PrismaClient, job: Job) {
  const video = await db.sourceVideo.findUnique({ where: { id: job.sourceVideoId || "" } })
  if (!video) throw new PermanentError("Source video is gone.")
  if (!video.permissionConfirmed) throw new PermanentError("Permission was not confirmed.")
  const settings = await getSettings(db)
  const storage = await storageFor(settings)
  const disk = diskStatus(storage.root, settings.diskWarnThresholdGb)
  if (disk.blocked) throw new PermanentError("Not enough free disk space to download a video.")
  const output = path.join(storage.sources, `${video.id}.mp4`)
  let liveStatus = ""
  try {
    const status = await runCommand("yt-dlp", buildLiveStatusArgs(video.sourceUrl), { timeoutMs: 90_000 })
    liveStatus = status.stdout.trim().split("\n").pop() || ""
  } catch {
    liveStatus = ""
  }
  if (liveStatus === "is_upcoming") throw new PermanentError("This stream has not started yet. Try again once it is live or finished.")
  if (liveStatus === "is_live") {
    const minutes = liveRecordMinutes()
    await updateJobProgress(db, job.id, 10, `Stream is live: recording the next ${minutes} minutes`)
    const args = buildLiveRecordArgs(video.sourceUrl, output)
    assertSafeYtDlpArgs(args)
    await rm(output, { force: true })
    const result = await runCommand("yt-dlp", args, { stopAfterMs: minutes * 60_000, timeoutMs: minutes * 60_000 + 5 * 60_000 })
    const size = await stat(output).then((info) => info.size).catch(() => 0)
    if (size < 100_000) {
      log("warn", "live recording failed", { code: result.code, tail: result.stderr.slice(-500) })
      throw new PermanentError("Could not record this live stream. Try again after the stream ends.")
    }
  } else {
    await updateJobProgress(db, job.id, 10, "Downloading with yt-dlp")
    const args = buildYtDlpArgs(video.sourceUrl, output)
    assertSafeYtDlpArgs(args)
    try {
      await runChecked("yt-dlp", args, 6 * 60 * 60 * 1000)
    } catch (error) {
      log("warn", "yt-dlp failed", { message: error instanceof Error ? error.message : String(error) })
      throw new PermanentError(downloadFailureMessage())
    }
  }
  await db.sourceVideo.update({ where: { id: video.id }, data: { localPath: output, status: "imported", error: "" } })
  await enqueueJob(db, { type: "process_video", sourceVideoId: video.id, unique: true })
  return { output }
}

export async function runProcess(db: PrismaClient, job: Job) {
  const video = await db.sourceVideo.findUnique({ where: { id: job.sourceVideoId || "" } })
  if (!video?.localPath) throw new PermanentError("The source file is missing.")
  const settings = await getSettings(db)
  const storage = await storageFor(settings)
  const disk = diskStatus(storage.root, settings.diskWarnThresholdGb)
  if (disk.blocked) throw new PermanentError("Not enough free disk space to process this video.")
  await db.sourceVideo.update({ where: { id: video.id }, data: { status: "processing", error: "" } })
  const payload = JSON.parse(job.payloadJson || "{}") as { rerankOnly?: boolean }
  if (payload.rerankOnly) {
    const transcript = await db.transcript.findUnique({ where: { sourceVideoId: video.id } })
    if (!transcript) throw new PermanentError("There is no transcript to rank again.")
    const segments = JSON.parse(transcript.segmentsJson) as Segment[]
    const result = await rankAndStore(db, video.id, segments, video.durationSec, job.id)
    await db.sourceVideo.update({ where: { id: video.id }, data: { status: "ready", error: "" } })
    return result
  }
  await updateJobProgress(db, job.id, 8, "Reading video details")
  const info = await probeFile(video.localPath)
  await db.sourceVideo.update({
    where: { id: video.id },
    data: { durationSec: info.durationSec, width: info.width, height: info.height },
  })
  await updateJobProgress(db, job.id, 18, "Extracting 16 kHz mono audio")
  const wav = path.join(storage.tmp, `${video.id}.wav`)
  const jsonBase = path.join(storage.tmp, `${video.id}-whisper`)
  await runChecked("ffmpeg", buildAudioExtractArgs(video.localPath, wav), 6 * 60 * 60 * 1000)
  await updateJobProgress(db, job.id, 35, "Transcribing with whisper.cpp")
  const binary = resolveWhisperBinary(settings.whisperBinaryPath)
  const model = resolveWhisperModel(settings.whisperModelPath)
  let segments: Segment[]
  try {
    segments = await transcribeWav({
      binary,
      model,
      wav,
      outputBase: jsonBase,
      threads: settings.whisperThreads,
    })
  } finally {
    await rm(wav, { force: true })
    await rm(`${jsonBase}.json`, { force: true })
  }
  if (segments.length === 0) throw new PermanentError("whisper.cpp found no speech in this video.")
  await db.transcript.upsert({
    where: { sourceVideoId: video.id },
    create: {
      sourceVideoId: video.id,
      segmentsJson: JSON.stringify(segments),
      text: segments.map((segment) => segment.text).join(" "),
      engine: "whisper.cpp",
    },
    update: {
      segmentsJson: JSON.stringify(segments),
      text: segments.map((segment) => segment.text).join(" "),
      engine: "whisper.cpp",
    },
  })
  const result = await rankAndStore(db, video.id, segments, info.durationSec, job.id)
  await db.sourceVideo.update({ where: { id: video.id }, data: { status: "ready", error: "" } })
  return result
}

export async function rankAndStore(
  db: PrismaClient,
  videoId: string,
  segments: Segment[],
  durationSec: number,
  jobId?: string,
) {
  const video = await db.sourceVideo.findUnique({ where: { id: videoId } })
  if (!video) throw new PermanentError("Source video is gone.")
  const settings = await getSettings(db)
  if (jobId) await updateJobProgress(db, jobId, 62, "Ranking moments")
  let model = null
  try {
    await listOllamaModels(settings.ollamaBaseUrl)
    model = ollamaModel(settings.ollamaBaseUrl, settings.ollamaModel)
  } catch {
    model = null
  }
  const detected = await detectHighlights({
    segments,
    durationSec,
    minDur: settings.minDurationSec,
    maxDur: settings.maxDurationSec,
    count: settings.clipsPerVideo,
    model,
    energy: (start, end) => measureRmsDb(video.localPath, start, end),
    scenes: (start, end) => detectScenes(video.localPath, start, end),
  })
  await db.clip.deleteMany({
    where: { sourceVideoId: videoId, status: { in: ["candidate", "ready", "failed"] } },
  })
  const created = []
  for (const clip of detected.clips) {
    const row = await db.clip.create({
      data: {
        sourceVideoId: videoId,
        startSec: clip.start,
        endSec: clip.end,
        title: clip.title,
        description: settings.autoMetadata ? clip.description : "",
        hashtagsJson: JSON.stringify(settings.autoMetadata ? clip.hashtags : ["#Shorts"]),
        confidence: clip.confidence,
        scoreJson: JSON.stringify(clip.scores),
        reason: clip.reason,
        engine: clip.engine,
        status: "candidate",
      },
    })
    await enqueueJob(db, { type: "render_clip", clipId: row.id, sourceVideoId: videoId, unique: true })
    created.push(row.id)
  }
  if (jobId) await updateJobProgress(db, jobId, 80, `Queued ${created.length} clips to render`)
  return { clips: created, notes: detected.notes }
}

export async function runRender(db: PrismaClient, job: Job) {
  const clip = await db.clip.findUnique({
    where: { id: job.clipId || "" },
    include: { sourceVideo: { include: { transcript: true } } },
  })
  if (!clip) throw new PermanentError("Clip is gone.")
  const settings = await getSettings(db)
  const storage = await storageFor(settings)
  const disk = diskStatus(storage.root, settings.diskWarnThresholdGb)
  if (disk.blocked) throw new PermanentError("Not enough free disk space to render this clip.")
  await db.clip.update({ where: { id: clip.id }, data: { status: "rendering", error: "" } })
  await updateJobProgress(db, job.id, 20, "Rendering 1080x1920")
  const segments = clip.sourceVideo.transcript
    ? (JSON.parse(clip.sourceVideo.transcript.segmentsJson) as Segment[])
    : []
  const outputPath = path.join(storage.clips, `${clip.id}.mp4`)
  const subtitlePath = path.join(storage.tmp, `${clip.id}.ass`)
  await mkdir(storage.clips, { recursive: true })
  const rendered = await renderShort({
    sourcePath: clip.sourceVideo.localPath,
    outputPath,
    start: clip.startSec,
    end: clip.endSec,
    mode: settings.cropMode as CropMode,
    encoder: resolveEncoder(settings.videoEncoder as "auto" | "libx264" | "h264_videotoolbox"),
    crf: settings.ffmpegCrf,
    preset: settings.ffmpegPreset,
    segments,
    subtitles: settings.subtitlesEnabled,
    subtitlePath,
  })
  await rm(subtitlePath, { force: true })
  const status = settings.manualReview ? "ready" : "approved"
  await db.clip.update({
    where: { id: clip.id },
    data: { outputPath: rendered.outputPath, status, error: "" },
  })
  if (!settings.manualReview && settings.publishFrequency === "after_approval") {
    await scheduleApprovedClip(db, clip.id)
  }
  if (settings.deleteSourcesAfterSuccess) await maybeDeleteSource(db, clip.sourceVideoId)
  return { outputPath: rendered.outputPath, durationSec: rendered.durationSec }
}

async function maybeDeleteSource(db: PrismaClient, videoId: string) {
  const settings = await getSettings(db)
  if (!settings.deleteSourcesAfterSuccess) return
  const pending = await db.clip.count({
    where: { sourceVideoId: videoId, status: { in: ["candidate", "rendering"] } },
  })
  if (pending > 0) return
  const video = await db.sourceVideo.findUnique({ where: { id: videoId } })
  if (!video) return
  const storage = await storageFor(settings)
  await removeIfInside(storage.root, video.localPath)
}

export async function scheduleApprovedClip(db: PrismaClient, clipId: string) {
  const settings = await getSettings(db)
  if (settings.publishFrequency === "manual") return null
  const runAt =
    settings.publishFrequency === "after_approval" ? nextOccurrence(new Date(), settings.scheduleTime) : new Date()
  return enqueueJob(db, {
    type: "upload_youtube",
    clipId,
    runAt,
    unique: true,
    payload: { privacy: settings.defaultPrivacy, scheduleAt: runAt.toISOString(), confirmPublic: false },
  })
}

export async function runUpload(db: PrismaClient, job: Job, client: YoutubeClient) {
  const payload = JSON.parse(job.payloadJson || "{}") as {
    privacy?: string
    scheduleAt?: string | null
    confirmPublic?: boolean
  }
  const clip = await db.clip.findUnique({ where: { id: job.clipId || "" } })
  if (!clip?.outputPath) throw new PermanentError("Render the clip before uploading it.")
  const settings = await getSettings(db)
  const privacy = normalizePrivacy(payload.privacy || settings.defaultPrivacy)
  const gate = assertPublicAllowed({
    privacy,
    confirmPublic: Boolean(payload.confirmPublic),
    allowUnattendedPublic: settings.allowUnattendedPublic,
    hasConfirmedFirstPublic: settings.hasConfirmedFirstPublic,
  })
  if (!gate.ok) throw new PermanentError(gate.error)
  if (gate.markFirstPublic) {
    await db.appSetting.update({ where: { id: "default" }, data: { hasConfirmedFirstPublic: true } })
  }
  const now = new Date()
  const scheduleAt = payload.scheduleAt ? new Date(payload.scheduleAt) : null
  const plan = youtubePublishPlan({ privacy, scheduleAt, now })
  if (plan.waitUntil && plan.waitUntil.getTime() > now.getTime() + 15_000) {
    return { deferred: true as const, runAt: plan.waitUntil }
  }
  await stat(clip.outputPath)
  const fileHash = await sha256File(clip.outputPath)
  const key = clipIdempotencyKey(clip.id, fileHash)
  const fresh = await getSettings(db)
  const result = await performUpload(db, client, {
    clipId: clip.id,
    idempotencyKey: key,
    filePath: clip.outputPath,
    title: clip.title,
    description: clip.description,
    hashtags: JSON.parse(clip.hashtagsJson || "[]") as string[],
    privacy: plan.uploadPrivacy,
    publishAt: plan.publishAt,
    scheduledAt: scheduleAt,
    marker: clipMarker(clip.id),
    categoryId: fresh.youtubeCategoryId || "20",
    quotaLimit: fresh.quotaLimit,
    quotaUsed: fresh.quotaUnitsUsed,
    quotaDay: fresh.quotaDay || quotaDay(now),
    now,
  })
  return result
}

export async function runCleanup(db: PrismaClient) {
  const settings = await getSettings(db)
  const storage = await storageFor(settings)
  const removed = await cleanTemp(storage.root, 30 * 60 * 1000)
  return { removed }
}

export async function scanSchedules(db: PrismaClient) {
  const settings = await getSettings(db)
  if (settings.publishFrequency !== "daily") return
  const now = new Date()
  const [hours, minutes] = settings.scheduleTime.split(":").map(Number)
  const slot = new Date(now)
  slot.setHours(hours || 0, minutes || 0, 0, 0)
  const today = quotaDay(now)
  if (now.getTime() < slot.getTime() || settings.lastAutoPublishDay === today) return
  const clips = await db.clip.findMany({ where: { status: "approved" } })
  for (const clip of clips) {
    const existing = await db.upload.findFirst({
      where: { clipId: clip.id, OR: [{ youtubeVideoId: { not: "" } }, { status: { in: ["uploading", "uploaded", "scheduled"] } }] },
    })
    if (existing) continue
    await enqueueJob(db, {
      type: "upload_youtube",
      clipId: clip.id,
      sourceVideoId: clip.sourceVideoId,
      unique: true,
      payload: { privacy: settings.defaultPrivacy, scheduleAt: null, confirmPublic: false },
    })
  }
  await db.appSetting.update({ where: { id: "default" }, data: { lastAutoPublishDay: today } })
}
