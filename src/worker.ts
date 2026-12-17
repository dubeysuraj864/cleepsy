// Standalone job worker: `npm run worker`. Runs imports, transcription,
// ranking, renders and uploads. Pair it with CLEEPSY_WORKER=external on the web app.
import "./lib/env"
process.env.CLEEPSY_WORKER_PROCESS = "1"
import { prisma } from "./lib/db"
import { log } from "./lib/log"
import { drainWorker, startWorker, stopWorker } from "./lib/queue/worker"

if (process.env.CLEEPSY_DISABLE_WORKER === "1") {
  log("error", "CLEEPSY_DISABLE_WORKER=1 is set; the worker would do nothing.")
  process.exit(1)
}

const drainMode = process.argv.includes("--drain") || process.env.CLEEPSY_WORKER_DRAIN === "1"

let shuttingDown = false
async function shutdown(signal: string) {
  if (shuttingDown) return
  shuttingDown = true
  log("info", "worker stopping", { signal })
  const { finished } = await stopWorker()
  if (!finished) log("warn", "worker stopped mid-job; it will be requeued on next start")
  await prisma.$disconnect().catch(() => undefined)
  process.exit(0)
}
process.on("SIGTERM", () => void shutdown("SIGTERM"))
process.on("SIGINT", () => void shutdown("SIGINT"))

async function notifySandboxIdle() {
  const url = process.env.CLEEPSY_CALLBACK_URL?.trim()
  const token = process.env.CLEEPSY_CALLBACK_TOKEN?.trim()
  const exp = Number(process.env.CLEEPSY_CALLBACK_EXP)
  if (!url || !token || !Number.isFinite(exp)) return
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, exp }),
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) {
      log("warn", "sandbox idle callback rejected", { status: res.status })
    }
  } catch (error) {
    log("warn", "sandbox idle callback failed", { message: error instanceof Error ? error.message : String(error) })
  }
}

if (drainMode) {
  void drainWorker()
    .then(async ({ processed }) => {
      log("info", "sandbox worker drained queue", { processed })
      await prisma.$disconnect().catch(() => undefined)
      await notifySandboxIdle()
      process.exit(0)
    })
    .catch(async (error) => {
      log("error", "sandbox worker failed", { message: error instanceof Error ? error.message : String(error) })
      await prisma.$disconnect().catch(() => undefined)
      process.exit(1)
    })
} else {
  startWorker()
}
