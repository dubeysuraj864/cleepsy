import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client"
import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { assertCanStartSource } from "@/lib/billing/plan"
import { prisma } from "@/lib/db"
import { HttpError } from "@/lib/http"
import { permissionRecord } from "@/lib/import/ytdlp"
import { startVideoExclusive } from "@/lib/queue/store"
import { sourceKey } from "@/lib/storage/blob"
import { storageContext } from "@/lib/storage/context"
import { diskStatus } from "@/lib/storage/disk"
import { createUserDriveResumableUpload } from "@/lib/storage/drive"
import { styleForNewVideo } from "@/lib/styles/store"
import { hasUserDrive } from "@/lib/youtube/google"

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = (await request.json().catch(() => ({}))) as {
      filename?: unknown
      contentType?: unknown
      sizeBytes?: unknown
      styleId?: unknown
      permissionConfirmed?: unknown
    }
    const permission = permissionRecord(body.permissionConfirmed === true)
    await assertCanStartSource(prisma, user.id)
    const { local, driver, settings } = await storageContext(prisma, user.id)
    if (driver === "local" && diskStatus(local.root, settings.diskWarnThresholdGb).blocked) {
      throw new HttpError(507, "Free disk space is below 2 GB. Free some space before uploading.")
    }

    const driveReady = driver !== "local" && (await hasUserDrive(prisma, user.id))
    if (driver !== "blob" && !driveReady) {
      return Response.json({ mode: "proxy" })
    }

    const original = typeof body.filename === "string" && body.filename.trim() ? body.filename.trim() : "upload.mp4"
    const ext = /\.([a-z0-9]{2,4})$/i.exec(original)?.[1]?.toLowerCase() || "mp4"
    const styleId = await styleForNewVideo(prisma, user.id, typeof body.styleId === "string" ? body.styleId : undefined)

    const video = await startVideoExclusive(prisma, user.id, (tx) =>
      tx.sourceVideo.create({
        data: {
          userId: user.id,
          styleId,
          title: original.replace(/\.[^.]+$/, "").slice(0, 120) || "Local upload",
          sourceType: "upload",
          status: "uploading",
          ...permission,
        },
      }),
    )

    if (driveReady) {
      try {
        const safeName = `${original.replace(/[^\w.-]+/g, "_").slice(0, 60)}-${video.id}.${ext}`
        const { uploadUrl } = await createUserDriveResumableUpload(prisma, user.id, {
          videoId: video.id,
          filename: safeName,
          contentType: typeof body.contentType === "string" ? body.contentType : undefined,
          sizeBytes: typeof body.sizeBytes === "number" ? body.sizeBytes : undefined,
          origin: request.headers.get("origin"),
        })
        return Response.json({ mode: "gdrive", videoId: video.id, uploadUrl }, { status: 201 })
      } catch (error) {
        if (driver !== "blob") {
          await prisma.sourceVideo.delete({ where: { id: video.id } }).catch(() => undefined)
          throw error
        }
        // Fall through to Vercel Blob only if Blob fallback is configured cleanly.
      }
    }

    const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim()
    if (!blobToken) {
      await prisma.sourceVideo.delete({ where: { id: video.id } }).catch(() => undefined)
      throw new HttpError(500, "BLOB_READ_WRITE_TOKEN is missing.")
    }

    const key = sourceKey(user.id, video.id, ext)
    try {
      const token = await generateClientTokenFromReadWriteToken({
        token: blobToken,
        pathname: key,
        allowedContentTypes: ["video/*", "application/octet-stream"],
        maximumSizeInBytes: MAX_UPLOAD_BYTES,
        addRandomSuffix: false,
        allowOverwrite: true,
        validUntil: Date.now() + 60 * 60 * 1000,
      })
      return Response.json({ mode: "blob", videoId: video.id, key, token }, { status: 201 })
    } catch (error) {
      await prisma.sourceVideo.delete({ where: { id: video.id } }).catch(() => undefined)
      throw error
    }
  })
}
