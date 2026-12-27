import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import path from "node:path"

import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { probeFile } from "@/lib/ffmpeg/probe"
import { HttpError, readJson } from "@/lib/http"
import { resolveLocalFolderPath, scanLocalFolder } from "@/lib/import/local-folder"
import { permissionRecord } from "@/lib/import/ytdlp"
import { enqueueJob } from "@/lib/queue/store"
import { clipKey, sourceKey } from "@/lib/storage/blob"
import { storageContext } from "@/lib/storage/context"
import { styleForNewVideo } from "@/lib/styles/store"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"

/** Scans a local folder on this Mac for video files and companion caption.txt metadata. */
export async function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    const rawPath = request.nextUrl.searchParams.get("path") || ""
    if (!rawPath.trim()) throw new HttpError(400, "Enter a folder path to scan.")
    let result: Awaited<ReturnType<typeof scanLocalFolder>>
    try {
      result = await scanLocalFolder(rawPath)
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : "Could not scan folder.")
    }

    const urls = result.items.map((item) => `file://${item.filePath}`)
    const existing = urls.length
      ? await prisma.sourceVideo.findMany({
          where: { userId: user.id, sourceUrl: { in: urls } },
          select: { sourceUrl: true, id: true, status: true },
        })
      : []
    const existingSet = new Set(existing.map((row) => row.sourceUrl))

    return Response.json({
      folderPath: result.folderPath,
      items: result.items.map((item) => ({
        ...item,
        alreadyImported: existingSet.has(`file://${item.filePath}`),
      })),
    })
  })
}

type ImportBody = {
  folderPath?: string
  filePaths?: string[]
  mode?: "ready" | "clip"
  autoApprove?: boolean
  permissionConfirmed?: boolean
  styleId?: string
}

/**
 * Imports selected videos from a local folder into Cleepsy.
 * - mode "ready": stores them as ready/approved clips immediately (skips Whisper & clipping).
 * - mode "clip": queues them as SourceVideos for highlight detection & clipping.
 */
export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<ImportBody>(request)
    const permission = permissionRecord(Boolean(body.permissionConfirmed))
    const mode = body.mode === "clip" ? "clip" : "ready"
    const autoApprove = body.autoApprove !== false

    if (!body.folderPath?.trim()) throw new HttpError(400, "Enter a local folder path.")
    const rootFolder = resolveLocalFolderPath(body.folderPath)
    const scanned = await scanLocalFolder(rootFolder).catch((error) => {
      throw new HttpError(400, error instanceof Error ? error.message : "Could not scan folder.")
    })

    const allowedByPath = new Map(scanned.items.map((item) => [item.filePath, item]))
    const requestedPaths =
      Array.isArray(body.filePaths) && body.filePaths.length > 0
        ? body.filePaths.map((p) => path.resolve(p))
        : scanned.items.map((item) => item.filePath)

    const selected = requestedPaths
      .map((p) => allowedByPath.get(p))
      .filter((item): item is NonNullable<typeof item> => Boolean(item))

    if (selected.length === 0) {
      throw new HttpError(400, "No valid video files selected from that folder.")
    }

    const { store } = await storageContext(prisma, user.id)
    const styleId = mode === "clip" ? await styleForNewVideo(prisma, user.id, body.styleId || undefined) : null

    const imported: Array<{ filePath: string; videoId: string; clipId?: string; jobId?: string; title: string }> = []
    const skipped: Array<{ filePath: string; reason: string }> = []

    for (const item of selected) {
      const sourceUrl = `file://${item.filePath}`
      const duplicate = await prisma.sourceVideo.findFirst({
        where: { userId: user.id, sourceUrl },
        select: { id: true },
      })
      if (duplicate) {
        skipped.push({ filePath: item.filePath, reason: "Already imported" })
        continue
      }
      const info = await stat(item.filePath).catch(() => null)
      if (!info?.isFile()) {
        skipped.push({ filePath: item.filePath, reason: "File missing" })
        continue
      }

      const probe = await probeFile(item.filePath).catch(() => ({
        durationSec: 0,
        width: 0,
        height: 0,
      }))

      const ext = path.extname(item.fileName).replace(/^\./, "").toLowerCase() || "mp4"

      if (mode === "ready") {
        const video = await prisma.sourceVideo.create({
          data: {
            userId: user.id,
            title: item.title.slice(0, 120),
            sourceType: "local_folder",
            sourceUrl,
            durationSec: probe.durationSec,
            width: probe.width,
            height: probe.height,
            status: "ready",
            ...permission,
          },
        })
        const clip = await prisma.clip.create({
          data: {
            userId: user.id,
            sourceVideoId: video.id,
            startSec: 0,
            endSec: probe.durationSec > 0 ? probe.durationSec : 60,
            title: item.title.slice(0, 100),
            description: item.description,
            hashtagsJson: JSON.stringify(item.hashtags),
            confidence: 1,
            scoreJson: JSON.stringify({}),
            reason: `Imported ready-to-publish from ${item.folderName}`,
            engine: "local_folder",
            status: autoApprove ? "approved" : "ready",
          },
        })
        const key = clipKey(user.id, clip.id)
        // Always stream-copy so the user's original file in ~/Downloads/reel-videos is never moved or deleted.
        await store.putStream(key, createReadStream(item.filePath))
        await prisma.clip.update({
          where: { id: clip.id },
          data: { outputKey: key, renderedAt: new Date() },
        })
        imported.push({ filePath: item.filePath, videoId: video.id, clipId: clip.id, title: item.title })
      } else {
        const video = await prisma.sourceVideo.create({
          data: {
            userId: user.id,
            styleId,
            title: item.title.slice(0, 120),
            sourceType: "local_folder",
            sourceUrl,
            durationSec: probe.durationSec,
            width: probe.width,
            height: probe.height,
            status: "imported",
            ...permission,
          },
        })
        const key = sourceKey(user.id, video.id, ext)
        // Always stream-copy so the user's original file in ~/Downloads/reel-videos is never moved or deleted.
        await store.putStream(key, createReadStream(item.filePath))
        await prisma.sourceVideo.update({
          where: { id: video.id },
          data: { sourceKey: key },
        })
        const queued = await enqueueJob(prisma, {
          type: "process_video",
          sourceVideoId: video.id,
          unique: true,
        })
        imported.push({ filePath: item.filePath, videoId: video.id, jobId: queued.job.id, title: item.title })
      }
    }

    return Response.json(
      {
        imported,
        skipped,
        mode,
        count: imported.length,
      },
      { status: 201 },
    )
  })
}
