import { execFileSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { PrismaClient } from "@prisma/client"

export async function tempDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "shortbay-db-"))
  const file = path.join(dir, "test.db")
  const url = `file:${file}`
  execFileSync("npx", ["prisma", "db", "push", "--skip-generate", "--accept-data-loss"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  })
  const db = new PrismaClient({ datasources: { db: { url } } })
  await db.appSetting.create({ data: { id: "default" } })
  return {
    db,
    async close() {
      await db.$disconnect()
    },
  }
}
