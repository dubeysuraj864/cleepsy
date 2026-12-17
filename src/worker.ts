// Standalone job worker: `npm run worker`. Runs imports, transcription,
// ranking, renders and uploads. Pair it with CLEEPSY_WORKER=external on the web app.
import "./lib/env"
import { prisma } from "./lib/db"
import { log } from "./lib/log"
import { startWorker, stopWorker } from "./lib/queue/worker"

if (process.env.CLEEPSY_DISABLE_WORKER === "1") {
  log("error", "CLEEPSY_DISABLE_WORKER=1 is set; the worker would do nothing.")
  process.exit(1)
}

startWorker()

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
