import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, openSync } from "node:fs"
import { spawn } from "node:child_process"
import path from "node:path"

import type { NextRequest } from "next/server"

import { withUser } from "@/lib/auth/user"
import { prisma } from "@/lib/db"
import { getServerSettings } from "@/lib/settings/store"

export { bridgeOptions as OPTIONS } from "@/lib/auth/local-bridge"

const WORKER_HEARTBEAT_STALE_MS = 2 * 60 * 1000

function hasCommand(cmd: string): boolean {
  try {
    execFileSync("which", [cmd], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

function isServerless(): boolean {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME)
}

export async function GET(request: NextRequest) {
  return withUser(request, async () => {
    const server = await getServerSettings(prisma)
    const heartbeatAt = server.workerHeartbeatAt
    const heartbeatFresh = Boolean(
      heartbeatAt && Date.now() - heartbeatAt.getTime() <= WORKER_HEARTBEAT_STALE_MS,
    )
    const serverless = isServerless()
    const inline = !serverless && (process.env.CLEEPSY_WORKER || "inline") === "inline"
    const workerEntryExists = !serverless && existsSync(path.join(process.cwd(), "src", "worker.ts"))

    const tools = serverless
      ? { ffmpeg: false, ytdlp: false, cloudflared: false }
      : {
          ffmpeg: hasCommand("ffmpeg"),
          ytdlp: hasCommand("yt-dlp"),
          cloudflared: hasCommand("cloudflared"),
        }

    const installed = !serverless && workerEntryExists && tools.ffmpeg
    const running = heartbeatFresh || inline

    return Response.json({
      running,
      inline,
      serverless,
      installed,
      heartbeatFresh,
      lastHeartbeatAt: heartbeatAt ? heartbeatAt.toISOString() : null,
      tools,
      installCommand: "git clone https://github.com/dubeysuraj864/cleepsy.git && cd cleepsy && bash scripts/setup-mac.sh && npm run worker",
      startCommand: "npm run worker",
      message: running
        ? inline
          ? "Worker is running inline inside the local server."
          : "Worker is online and processing jobs."
        : serverless
          ? "No local worker detected. Install and start the worker on your Mac to process local folders and uploads."
          : !installed
            ? "Local worker dependencies (like ffmpeg) are missing. Run setup to install."
            : "Local worker is installed and ready to start.",
    })
  })
}

export async function POST(request: NextRequest) {
  return withUser(request, async () => {
    if (isServerless()) {
      return Response.json(
        {
          ok: false,
          needsInstall: true,
          message:
            "This hosted Vercel app cannot spawn a process on your Mac. Install and run the local worker on your computer:",
          installCommand:
            "git clone https://github.com/dubeysuraj864/cleepsy.git && cd cleepsy && bash scripts/setup-mac.sh && npm run worker",
          startCommand: "npm run worker",
        },
        { status: 200 },
      )
    }

    if ((process.env.CLEEPSY_WORKER || "inline") === "inline") {
      return Response.json({
        ok: true,
        alreadyRunning: true,
        inline: true,
        message: "Worker is already running inline inside this local Cleepsy server.",
      })
    }

    const workerScript = path.join(process.cwd(), "src", "worker.ts")
    if (!existsSync(workerScript) || !hasCommand("ffmpeg")) {
      return Response.json(
        {
          ok: false,
          needsInstall: true,
          message: "Local worker or ffmpeg is not installed. Run scripts/setup-mac.sh to install.",
          installCommand: "bash scripts/setup-mac.sh",
        },
        { status: 200 },
      )
    }

    const logDir = path.join(process.cwd(), "data")
    mkdirSync(logDir, { recursive: true })
    const logFd = openSync(path.join(logDir, "worker.log"), "a")
    const child = spawn("npm", ["run", "worker"], {
      cwd: process.cwd(),
      detached: true,
      stdio: ["ignore", logFd, logFd],
      env: { ...process.env },
    })
    child.unref()

    return Response.json({
      ok: true,
      started: true,
      pid: child.pid,
      message: "Local worker started in the background (logs: data/worker.log).",
    })
  })
}
