export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  if (process.env.NEXT_PHASE === "phase-production-build") return
  // CLEEPSY_WORKER=external: jobs run in `npm run worker` (its own machine or
  // container); the web app only enqueues them.
  if ((process.env.CLEEPSY_WORKER || "").trim().toLowerCase() === "external") return
  const { startWorker } = await import("./lib/queue/worker")
  startWorker()
}
