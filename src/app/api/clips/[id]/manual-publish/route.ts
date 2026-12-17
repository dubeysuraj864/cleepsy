import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { HttpError, readJson } from "@/lib/http"
import {
  extractYoutubeVideoId,
  formatStudioDescription,
  normalizePrivacy,
  youtubeTags,
} from "@/lib/youtube/policy"

/** Records a free manual upload done via YouTube Studio (consumes 0 API quota units). */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const clip = await prisma.clip.findFirst({ where: { id, userId: user.id } })
    if (!clip) throw new HttpError(404, "Clip not found.")
    if (!clip.outputKey) throw new HttpError(400, "Render the clip before marking it uploaded.")
    if (clip.status === "published" || clip.status === "uploaded") {
      throw new HttpError(400, "This clip is already marked as published.")
    }
    const existingUpload = await prisma.upload.findFirst({
      where: {
        clipId: clip.id,
        OR: [{ youtubeVideoId: { not: "" } }, { status: { in: ["uploading", "uploaded", "scheduled"] } }],
      },
    })
    if (existingUpload) {
      throw new HttpError(400, "This clip already has an active or completed upload.")
    }

    const body = await readJson<{ youtubeUrl?: string; privacy?: string }>(request).catch(() => ({} as { youtubeUrl?: string; privacy?: string }))
    const youtubeVideoId = body.youtubeUrl ? extractYoutubeVideoId(String(body.youtubeUrl)) : ""
    if (body.youtubeUrl?.trim() && !youtubeVideoId) {
      throw new HttpError(400, "Enter a valid YouTube URL or 11-character video ID, or leave it blank.")
    }

    const hashtags = safeTags(clip.hashtagsJson)
    const privacy = normalizePrivacy(String(body.privacy || "public"))
    const description = formatStudioDescription(clip.description, hashtags)

    const upload = await prisma.$transaction(async (tx) => {
      const created = await tx.upload.create({
        data: {
          userId: user.id,
          clipId: clip.id,
          platform: "youtube_studio",
          idempotencyKey: `studio:${clip.id}`,
          youtubeVideoId,
          privacy,
          title: clip.title.slice(0, 100),
          description,
          tagsJson: JSON.stringify(youtubeTags(hashtags)),
          status: "uploaded",
          quotaUnits: 0,
        },
      })
      await tx.clip.update({
        where: { id: clip.id },
        data: { status: "published" },
      })
      return created
    })

    return Response.json({ ok: true, upload })
  })
}

function safeTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}
