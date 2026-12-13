import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { readJson } from "@/lib/http"
import { storageContext } from "@/lib/storage/context"
import { cleanTemp } from "@/lib/storage/disk"

export async function POST(request: NextRequest) {
  return withUser(request, async (user) => {
    const body = await readJson<{ publishedRenders?: boolean }>(request).catch(() => ({ publishedRenders: false }))
    const { local: storage, store } = await storageContext(prisma)
    // The temp folder is shared by every user's jobs; only an admin may empty it.
    const tempRemoved = user.role === "admin" ? await cleanTemp(storage.root, 0) : 0
    let rendersRemoved = 0
    if (body.publishedRenders) {
      const uploads = await prisma.upload.findMany({ where: { userId: user.id, status: "uploaded" }, include: { clip: true } })
      for (const upload of uploads) {
        if (!upload.clip.outputKey) continue
        await store.delete(upload.clip.outputKey)
        await prisma.clip.update({ where: { id: upload.clipId }, data: { outputKey: "" } })
        rendersRemoved += 1
      }
    }
    return Response.json({ tempRemoved, rendersRemoved })
  })
}
