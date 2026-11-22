import { randomUUID } from "node:crypto"

import type { PrismaClient } from "@prisma/client"

import { isPermanentError } from "../http"
import { log } from "../log"
import { backoffMs, failureDisposition, recoveryAction } from "./policy"

export type EnqueueInput = {
  type: string
  payload?: unknown
  sourceVideoId?: string | null
  clipId?: string | null
  maxAttempts?: number
  runAt?: Date
  unique?: boolean
}

export async function enqueueJob(db: PrismaClient, input: EnqueueInput) {
  if (input.unique) {
    const existing = await db.job.findFirst({
      where: {
        type: input.type,
        sourceVideoId: input.sourceVideoId ?? null,
        clipId: input.clipId ?? null,
        status: { in: ["pending", "running"] },
      },
    })
    if (existing) return { job: existing, created: false }
  }
  const job = await db.job.create({
    data: {
      type: input.type,
      payloadJson: JSON.stringify(input.payload ?? {}),
      sourceVideoId: input.sourceVideoId ?? null,
      clipId: input.clipId ?? null,
      maxAttempts: input.maxAttempts ?? 3,
      nextRunAt: input.runAt ?? new Date(),
      status: "pending",
      message: "Queued",
    },
  })
  return { job, created: true }
}

export async function claimNext(db: PrismaClient, now = new Date()) {
  const candidate = await db.job.findFirst({
    where: { status: "pending", nextRunAt: { lte: now } },
    orderBy: { nextRunAt: "asc" },
  })
  if (!candidate) return null
  const lockToken = randomUUID()
  const updated = await db.job.updateMany({
    where: { id: candidate.id, status: "pending" },
    data: {
      status: "running",
      lockedAt: now,
      lockToken,
      attempts: { increment: 1 },
      message: "Running",
    },
  })
  if (updated.count === 0) return null
  return db.job.findUnique({ where: { id: candidate.id } })
}

export async function completeJob(db: PrismaClient, id: string, result?: unknown) {
  await db.job.update({
    where: { id },
    data: {
      status: "succeeded",
      progress: 100,
      message: "Done",
      error: "",
      lockedAt: null,
      resultJson: result === undefined ? "" : JSON.stringify(result),
    },
  })
}

export async function updateJobProgress(db: PrismaClient, id: string, progress: number, message: string) {
  await db.job.update({
    where: { id },
    data: { progress: Math.max(0, Math.min(100, Math.round(progress))), message: message.slice(0, 240) },
  })
}

export async function failJob(db: PrismaClient, id: string, error: unknown, now = new Date()) {
  const job = await db.job.findUnique({ where: { id } })
  if (!job) return null
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 800)
  const disposition = failureDisposition(job.attempts, job.maxAttempts, isPermanentError(error))
  if (disposition === "retry") {
    const nextRunAt = new Date(now.getTime() + backoffMs(job.attempts))
    log("warn", "job will retry", { id, type: job.type, attempts: job.attempts, message })
    return db.job.update({
      where: { id },
      data: {
        status: "pending",
        lockedAt: null,
        lockToken: "",
        error: message,
        message: `Retrying after a failure`,
        nextRunAt,
      },
    })
  }
  log("error", "job failed", { id, type: job.type, message })
  return db.job.update({
    where: { id },
    data: {
      status: "failed",
      lockedAt: null,
      lockToken: "",
      error: message,
      message: "Failed",
    },
  })
}

/** startup=true: this process just started, so every running job was orphaned by the previous process. */
export async function recoverStaleJobs(db: PrismaClient, now = new Date(), startup = false) {
  const running = await db.job.findMany({ where: { status: "running" } })
  let requeued = 0
  let failed = 0
  for (const job of running) {
    const action = startup
      ? job.attempts >= job.maxAttempts
        ? "fail"
        : "requeue"
      : recoveryAction(
      {
        status: job.status,
        lockedAt: job.lockedAt,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        type: job.type,
      },
      now,
    )
    if (action === "requeue") {
      await db.job.update({
        where: { id: job.id },
        data: {
          status: "pending",
          lockedAt: null,
          lockToken: "",
          nextRunAt: new Date(now.getTime() + backoffMs(job.attempts)),
          message: "Recovered after the worker stopped",
        },
      })
      requeued += 1
    } else if (action === "fail") {
      await db.job.update({
        where: { id: job.id },
        data: {
          status: "failed",
          lockedAt: null,
          lockToken: "",
          error: "Stopped after the retry limit while the worker was down.",
          message: "Failed",
        },
      })
      failed += 1
    }
  }
  return { requeued, failed }
}

export async function hasActiveVideoJob(db: PrismaClient) {
  const count = await db.job.count({
    where: { type: { in: ["import_youtube", "process_video"] }, status: { in: ["pending", "running"] } },
  })
  return count > 0
}
