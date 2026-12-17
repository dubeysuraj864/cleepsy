export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  if (process.env.NEXT_PHASE === "phase-production-build") return
  // Only "inline" runs the worker inside the Next.js server; "external" and "sandbox" run separately.
  const { workerMode } = await import("./lib/queue/heartbeat")
  if (workerMode() !== "inline") return
  const { startWorker } = await import("./lib/queue/worker")
  startWorker()
}
