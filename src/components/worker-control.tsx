"use client"

import { CheckCircle2, Copy, Loader2, Play, Terminal } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { api } from "@/components/format"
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

export function WorkerControl() {
  const [status, setStatus] = useState<WorkerStatus | null>(null)
  const [starting, setStarting] = useState(false)
  const [installOpen, setInstallOpen] = useState(false)

  async function refresh() {
    try {
      const next = await api<WorkerStatus>("/api/worker/local")
      setStatus(next)
    } catch {
      /* ignore transient fetch errors */
    }
  }

  useEffect(() => {
    void refresh()
    const id = setInterval(() => void refresh(), 20_000)
    return () => clearInterval(id)
  }, [])

  async function startWorker() {
    setStarting(true)
    try {
      const res = await api<{
        ok: boolean
        needsInstall?: boolean
        alreadyRunning?: boolean
        started?: boolean
        message: string
        installCommand?: string
      }>("/api/worker/local", { method: "POST" })
      if (res.needsInstall) {
        setInstallOpen(true)
        toast.info("Local worker needs to be installed on your Mac.")
      } else if (res.alreadyRunning || res.started) {
        toast.success(res.message)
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
