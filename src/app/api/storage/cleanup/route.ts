import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { readJson } from "@/lib/http"
import { getSettings } from "@/lib/settings/store"
import { cleanTemp, ensureStorage, removeIfInside, resolveStorageDir } from "@/lib/storage/disk"

export async function POST(request: NextRequest) {
  return withApi(request, async () => {
    const body = await readJson<{ publishedRenders?: boolean }>(request).catch(() => ({ publishedRenders: false }))
    const settings = await getSettings(prisma)
    const storage = await ensureStorage(resolveStorageDir(settings.storageDir, process.env.STORAGE_DIR))
    const tempRemoved = await cleanTemp(storage.root, 0)
    let rendersRemoved = 0
    if (body.publishedRenders) {
      const uploads = await prisma.upload.findMany({ where: { status: "uploaded" }, include: { clip: true } })
      for (const upload of uploads) {
        if (!upload.clip.outputPath) continue
        await removeIfInside(storage.root, upload.clip.outputPath)
        await prisma.clip.update({ where: { id: upload.clipId }, data: { outputPath: "" } })
        rendersRemoved += 1
      }
    }
    return Response.json({ tempRemoved, rendersRemoved })
  })
}
