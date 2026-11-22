import type { NextRequest } from "next/server"

import { withApi } from "@/lib/api"
import { prisma } from "@/lib/db"
import { getSettings } from "@/lib/settings/store"
import { diskStatus, resolveStorageDir } from "@/lib/storage/disk"
import { toolReport } from "@/lib/system/doctor"

export async function GET(request: NextRequest) {
  return withApi(request, async () => {
    const settings = await getSettings(prisma)
    const root = resolveStorageDir(settings.storageDir, process.env.STORAGE_DIR)
    return Response.json({ tools: toolReport(settings), disk: diskStatus(root, settings.diskWarnThresholdGb) })
  })
}
