import cron from "node-cron"

import { prepareDatabase, prisma } from "../db"
import { log } from "../log"
import { runCleanup, runImport, runProcess, runRender, runUpload, scanSchedules } from "../pipeline/jobs"
import { youtubeApi } from "../youtube/google"
import { claimNext, completeJob, failJob, recoverStaleJobs } from "./store"

const globalState = globalThis as unknown as { shortbayWorker?: boolean }
let ticking = false

async function dispatch(job: NonNullable<Awaited<ReturnType<typeof claimNext>>>) {
  if (job.type === "import_youtube") return runImport(prisma, job)
  if (job.type === "process_video") return runProcess(prisma, job)
  if (job.type === "render_clip") return runRender(prisma, job)
  if (job.type === "upload_youtube") return runUpload(prisma, job, await youtubeApi(prisma))
  if (job.type === "cleanup") return runCleanup(prisma)
  throw new Error(`Unknown job type ${job.type}`)
}

export async function tick() {
  if (ticking) return
  ticking = true
  try {
    const job = await claimNext(prisma)
    if (!job) return
    try {
      const result = await dispatch(job)
      if (result && typeof result === "object" && "deferred" in result && result.deferred && "runAt" in result) {
        await prisma.job.update({
          where: { id: job.id },
          data: {
            status: "pending",
            lockedAt: null,
            lockToken: "",
            attempts: Math.max(0, job.attempts - 1),
            nextRunAt: result.runAt as Date,
            message: "Waiting for the scheduled time",
          },
        })
        return
      }
      await completeJob(prisma, job.id, result)
    } catch (error) {
      await failJob(prisma, job.id, error)
      if (job.sourceVideoId && (job.type === "import_youtube" || job.type === "process_video")) {
        const message = error instanceof Error ? error.message : "Failed"
        await prisma.sourceVideo.update({
          where: { id: job.sourceVideoId },
          data: { status: "failed", error: message.slice(0, 500) },
        }).catch(() => undefined)
      }
      if (job.clipId && job.type === "render_clip") {
        await prisma.clip.update({
          where: { id: job.clipId },
          data: { status: "failed", error: error instanceof Error ? error.message.slice(0, 500) : "Render failed" },
        }).catch(() => undefined)
      }
    }
  } finally {
    ticking = false
  }
}

export function startWorker() {
  if (process.env.SHORTBAY_DISABLE_WORKER === "1") return
  if (globalState.shortbayWorker) return
  globalState.shortbayWorker = true
  void (async () => {
    await prepareDatabase()
    const recovered = await recoverStaleJobs(prisma, new Date(), true)
    if (recovered.requeued || recovered.failed) log("info", "recovered jobs after startup", recovered)
    setInterval(() => {
      void tick().catch((error) => log("error", "worker tick failed", { message: String(error) }))
    }, 1000)
    cron.schedule(
      "* * * * *",
      () => {
        void scanSchedules(prisma).catch((error) => log("error", "schedule scan failed", { message: String(error) }))
        void runCleanup(prisma).catch(() => undefined)
      },
      { noOverlap: true },
    )
    log("info", "shortbay worker started")
  })().catch((error) => {
    globalState.shortbayWorker = false
    log("error", "worker failed to start", { message: error instanceof Error ? error.message : String(error) })
  })
}
