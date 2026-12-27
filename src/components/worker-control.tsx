"use client"

import { CheckCircle2, Copy, Loader2, Play, Terminal } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { api } from "@/components/format"
import { localMediaBase } from "@/lib/client/media-url"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

type WorkerStatus = {
  running: boolean
  inline: boolean
  serverless: boolean
  installed: boolean
  lastHeartbeatAt: string | null
  tools: { ffmpeg: boolean; ytdlp: boolean; cloudflared: boolean }
  installCommand: string
  startCommand: string
  message: string
}

function bridgeBase(): string {
  if (typeof window === "undefined") return ""
  const host = window.location.hostname
  if (host === "127.0.0.1" || host === "localhost") return ""
  return localMediaBase()
}

export function WorkerControl() {
  const [status, setStatus] = useState<WorkerStatus | null>(null)
  const [starting, setStarting] = useState(false)
  const [installOpen, setInstallOpen] = useState(false)

  async function refresh() {
    try {
      const base = bridgeBase()
      if (base) {
        try {
          const localRes = await fetch(`${base}/api/worker/local`)
          if (localRes.ok) {
            setStatus((await localRes.json()) as WorkerStatus)
            return
          }
        } catch {
          /* fall back to hosted status check */
        }
      }
      const next = await api<WorkerStatus>("/api/worker/local")
      setStatus(next)
    } catch {
      /* ignore transient fetch errors */
    }
  }

  useEffect(() => {
    const kick = setTimeout(() => void refresh(), 0)
    const id = setInterval(() => void refresh(), 20_000)
    return () => {
      clearTimeout(kick)
      clearInterval(id)
    }
  }, [])

  async function startWorker() {
    setStarting(true)
    try {
      const base = bridgeBase()
      const res = base
        ? await fetch(`${base}/api/worker/local`, { method: "POST" })
            .then((r) => r.json())
            .catch(() => api("/api/worker/local", { method: "POST" }))
        : await api("/api/worker/local", { method: "POST" })
      const body = res as {
        ok: boolean
        needsInstall?: boolean
        alreadyRunning?: boolean
        started?: boolean
        message: string
        installCommand?: string
      }
      if (body.needsInstall) {
        setInstallOpen(true)
        toast.info("Local worker needs to be installed on your Mac.")
      } else if (body.alreadyRunning || body.started) {
        toast.success(body.message)
      }
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start worker")
    } finally {
      setStarting(false)
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast.success("Command copied")
    } catch {
      toast.error("Could not copy command")
    }
  }

  if (!status) return null

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant={status.running ? "secondary" : "outline"}
          className="gap-1.5 font-mono text-[10.5px]"
          title={status.message}
        >
          {status.running ? (
            <CheckCircle2 className="size-3 text-primary" />
          ) : (
            <Terminal className="size-3 text-muted-foreground" />
          )}
          {status.running ? (status.inline ? "Worker: inline" : "Worker: online") : "Worker: offline"}
        </Badge>
        {!status.running ? (
          <Button size="sm" variant="outline" disabled={starting} onClick={() => void startWorker()}>
            {starting ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
            Start worker
          </Button>
        ) : null}
      </div>

      <Dialog open={installOpen} onOpenChange={setInstallOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Install local worker</DialogTitle>
            <DialogDescription>
              {status.message} Run this command on your Mac to install dependencies and start the worker:
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <pre className="overflow-x-auto border border-border bg-muted p-3 font-mono text-[11px] leading-relaxed">
              {status.installCommand}
            </pre>
            <Button size="sm" variant="outline" onClick={() => void copy(status.installCommand)}>
              <Copy className="size-3.5" />
              Copy install command
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setInstallOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
