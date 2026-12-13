import type { PrismaClient } from "@prisma/client"

import { getServerSettings } from "../settings/store"
import { blobStore, storageDriver } from "./blob"
import { ensureStorage, resolveStorageDir } from "./disk"

/** Local folders (scratch, cache, or the whole library with the local driver) plus the blob store. */
export async function storageContext(db: PrismaClient) {
  const settings = await getServerSettings(db)
  const local = await ensureStorage(resolveStorageDir(settings.storageDir, process.env.STORAGE_DIR))
  return { settings, local, store: blobStore(local.root), driver: storageDriver() }
}
