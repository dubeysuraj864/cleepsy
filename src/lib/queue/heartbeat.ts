import { hostname } from "node:os"

import type { PrismaClient } from "@prisma/client"

import { getServerSettings } from "../settings/store"
import { storageContext } from "../storage/context"
import { diskStatus } from "../storage/disk"
import { toolReport } from "../system/doctor"

/** "inline": the worker runs inside the web server (local dev). "external": `npm run worker` elsewhere. */
export function workerMode(env: NodeJS.ProcessEnv = process.env): "inline" | "external" {
  return (env.CLEEPSY_WORKER || "").trim().toLowerCase() === "external" ? "external" : "inline"
}

export const HEARTBEAT_STALE_MS = 3 * 60 * 1000

type Report = { tools: ReturnType<typeof toolReport>; disk: ReturnType<typeof diskStatus>; host: string; pid: number }

/** Called by the worker every minute: proves it is alive and shares what it can run. */
export async function recordHeartbeat(db: PrismaClient, now = new Date()) {
  const { settings, local } = await storageContext(db)
  const report: Report = {
    tools: toolReport(settings),
    disk: diskStatus(local.root, settings.diskWarnThresholdGb),
    host: process.env.VERCEL_REGION ? `vercel (${process.env.VERCEL_REGION})` : hostname(),
    pid: process.pid,
  }
  await db.appSetting.update({
    where: { id: "default" },
    data: { workerHeartbeatAt: now, workerReportJson: JSON.stringify(report) },
  })
  return report
}

/**
 * Tools and disk as seen by the machine that does the work. Inline, that is
 * this process. External, it is the worker's last heartbeat; null until one arrives.
 */
export async function workerHealth(db: PrismaClient, now = new Date()) {
  const mode = workerMode()
  const server = await getServerSettings(db)
  const lastSeenAt = server.workerHeartbeatAt
  const online = Boolean(lastSeenAt && now.getTime() - lastSeenAt.getTime() < HEARTBEAT_STALE_MS)
  if (mode === "inline") {
    const { local } = await storageContext(db)
    return {
      worker: { mode, online: true, lastSeenAt, host: hostname() },
      tools: toolReport(server),
      disk: diskStatus(local.root, server.diskWarnThresholdGb),
    }
  }
  let report: Report | null = null
  try {
    report = server.workerReportJson ? (JSON.parse(server.workerReportJson) as Report) : null
  } catch {
    report = null
  }
  return {
    worker: { mode, online, lastSeenAt, host: report?.host ?? null },
    tools: online ? (report?.tools ?? null) : null,
    disk: online ? (report?.disk ?? null) : null,
  }
}
