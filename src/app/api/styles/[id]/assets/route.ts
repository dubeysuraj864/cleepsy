import { Readable, Transform } from "node:stream"

import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { probeFile } from "@/lib/ffmpeg/probe"
import { HttpError } from "@/lib/http"
import { styleAssetKey } from "@/lib/storage/blob"
import { storageContext } from "@/lib/storage/context"
import { fontFamilyName } from "@/lib/styles/font"
import { parseProfile } from "@/lib/styles/profile"
import {
  ASSET_RULES,
  CONTENT_TYPES,
  MAX_SAMPLE_SECONDS,
  assetExtension,
  isAssetKind,
  ownedStyle,
  publicStyle,
} from "@/lib/styles/store"

/** Counts bytes as they stream and stops the upload once it passes the limit. */
function byteLimit(maxBytes: number, onSize: (bytes: number) => void) {
  let seen = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length
      onSize(seen)
      if (seen > maxBytes) done(new HttpError(413, `That file is over ${Math.round(maxBytes / 1024 / 1024)} MB.`))
      else done(null, chunk)
    },
  })
}

/**
 * Uploads one file to a style. Headers: x-asset-kind (sample | reference |
 * logo | overlay | font) and x-filename. The body is the raw file.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await context.params
    const style = await ownedStyle(prisma, user.id, id)
    const kind = request.headers.get("x-asset-kind")
    if (!isAssetKind(kind)) throw new HttpError(400, "Unknown file type for a style.")
    const rules = ASSET_RULES[kind]
    const filename = decodeURIComponent(request.headers.get("x-filename") || "file").replace(/[^\w .()-]/g, "").slice(0, 120) || "file"
    const ext = assetExtension(kind, filename)
    const existing = style.assets.filter((asset) => asset.kind === kind)
    // Single-slot kinds (logo, overlay, font) are replaced; the others have a count limit.
    if (rules.maxCount > 1 && existing.length >= rules.maxCount) {
      throw new HttpError(400, `A style holds up to ${rules.maxCount} ${rules.label.toLowerCase()}s. Remove one first.`)
    }
    const declared = Number(request.headers.get("content-length") || 0)
    if (declared > rules.maxBytes) throw new HttpError(413, `That file is over ${Math.round(rules.maxBytes / 1024 / 1024)} MB.`)
    if (!request.body) throw new HttpError(400, "The upload was empty.")

    const { store } = await storageContext(prisma)
    const asset = await prisma.styleAsset.create({
      data: { styleId: style.id, userId: user.id, kind, key: "", filename, contentType: CONTENT_TYPES[ext] ?? "" },
    })
    const key = styleAssetKey(user.id, asset.id, ext)
    let size = 0
    let fontFamily = ""
    try {
      const body = Readable.fromWeb(request.body as unknown as import("node:stream/web").ReadableStream)
      if (kind === "font") {
        // Fonts are small; read whole so the family name can be pulled out.
        const chunks: Buffer[] = []
        for await (const chunk of body.pipe(byteLimit(rules.maxBytes, (bytes) => (size = bytes)))) chunks.push(chunk as Buffer)
        const buffer = Buffer.concat(chunks)
        fontFamily = fontFamilyName(buffer)
        if (!fontFamily) throw new HttpError(400, "That file doesn't look like a TrueType or OpenType font.")
        await store.putStream(key, Readable.from(buffer), CONTENT_TYPES[ext])
      } else {
        await store.putStream(key, body.pipe(byteLimit(rules.maxBytes, (bytes) => (size = bytes))), CONTENT_TYPES[ext])
      }
      let meta: { durationSec?: number; width?: number; height?: number } = {}
      const localFile = store.localPath(key)
      if (kind === "sample" && localFile) {
        const info = await probeFile(localFile)
        if (!info.durationSec || !info.width) throw new HttpError(400, "That file couldn't be read as a video.")
        if (info.durationSec > MAX_SAMPLE_SECONDS + 1) {
          throw new HttpError(400, `Sample Shorts can be up to ${MAX_SAMPLE_SECONDS / 60} minutes. This one is ${Math.round(info.durationSec)}s.`)
        }
        meta = { durationSec: info.durationSec, width: info.width, height: info.height }
      }
      await prisma.styleAsset.update({ where: { id: asset.id }, data: { key, sizeBytes: size, fontFamily, ...meta } })
    } catch (error) {
      await prisma.styleAsset.delete({ where: { id: asset.id } }).catch(() => undefined)
      await store.delete(key).catch(() => undefined)
      throw error
    }

    // Replace the previous logo/overlay/font, and point the profile at the new one.
    if (rules.maxCount === 1) {
      for (const old of existing) {
        await prisma.styleAsset.delete({ where: { id: old.id } }).catch(() => undefined)
        await store.delete(old.key).catch(() => undefined)
      }
      const profile = parseProfile(style.profileJson)
      if (kind === "logo") profile.logoAssetId = asset.id
      if (kind === "overlay") profile.overlayAssetId = asset.id
      if (kind === "font") {
        profile.fontAssetId = asset.id
        profile.captions.font = fontFamily.replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 60) || profile.captions.font
      }
      await prisma.style.update({ where: { id: style.id }, data: { profileJson: JSON.stringify(profile) } })
    }
    return Response.json({ style: publicStyle(await ownedStyle(prisma, user.id, style.id)) }, { status: 201 })
  })
}
