import { readFile, stat } from "node:fs/promises"
import path from "node:path"

import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { HttpError } from "@/lib/http"
import { resolveLocalFolderPath } from "@/lib/import/local-folder"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"

const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
}

/** Streams a sibling cover image (cover.png/jpg) for local-folder grid previews. */
export async function GET(request: NextRequest) {
  return withUser(request, async () => {
    const rawPath = request.nextUrl.searchParams.get("path") || ""
    if (!rawPath.trim()) throw new HttpError(400, "Missing cover path.")
    const fullPath = resolveLocalFolderPath(rawPath)
    const ext = path.extname(fullPath).toLowerCase()
    const contentType = ALLOWED_IMAGE_TYPES[ext]
    if (!contentType) throw new HttpError(400, "Only image cover files are supported.")
    const info = await stat(fullPath).catch(() => null)
    if (!info?.isFile()) throw new HttpError(404, "Cover image not found.")
    const bytes = await readFile(fullPath)
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": contentType,
        "cache-control": "private, max-age=3600",
      },
    })
  })
}
