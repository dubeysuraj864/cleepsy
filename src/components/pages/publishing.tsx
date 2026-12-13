"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"

import { api } from "@/components/format"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { PageSkeleton } from "@/components/ui/page"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

type Status = {
  connected: boolean
  channelTitle: string
  quota: { used: number; limit: number; remaining: number }
  uploads: {
    id: string
    status: string
    privacy: string
    title: string
    error: string
    youtubeVideoId: string
    createdAt: string
  }[]
  settings: { hasConfirmedFirstPublic: boolean; allowUnattendedPublic: boolean; defaultPrivacy: string }
}

type Clip = { id: string; title: string; status: string; outputKey: string }

export function PublishingPage() {
  const [status, setStatus] = useState<Status | null>(null)
  const [clips, setClips] = useState<Clip[]>([])
  const [error, setError] = useState("")
  const [connectError, setConnectError] = useState("")
  const [privacy, setPrivacy] = useState("private")
  const [scheduleAt, setScheduleAt] = useState("")
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [pendingClip, setPendingClip] = useState<string | null>(null)

  async function load() {
    try {
      const [next, library] = await Promise.all([
        api<Status>("/api/youtube/status"),
        api<{ clips: Clip[] }>("/api/clips?status=approved"),
      ])
      setStatus(next)
      setPrivacy(next.settings.defaultPrivacy || "private")
      setClips(library.clips.filter((clip) => clip.outputKey))
      setError("")
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load publishing")
    }
  }

  useEffect(() => {
    const kick = setTimeout(() => {
      void load()
      // Result of the YouTube connect round trip; shown once, then removed from the address.
      const url = new URL(window.location.href)
      const failed = url.searchParams.get("youtube_error")
      if (failed) setConnectError(failed)
      if (url.searchParams.get("connected") === "1") toast.success("YouTube connected")
      if (failed || url.searchParams.has("connected")) {
        url.searchParams.delete("youtube_error")
        url.searchParams.delete("connected")
        window.history.replaceState(null, "", url.pathname + url.search)
      }
    }, 0)
    return () => clearTimeout(kick)
  }, [])

  async function connect() {
    try {
      const body = await api<{ url: string }>("/api/youtube/auth")
      window.location.href = body.url
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Could not start YouTube sign-in")
    }
  }

  async function upload(clipId: string, confirmPublic: boolean) {
    try {
      await api("/api/youtube/upload", {
        method: "POST",
        body: JSON.stringify({
          clipId,
          privacy,
          scheduleAt: scheduleAt ? new Date(scheduleAt).toISOString() : null,
          confirmPublic,
        }),
      })
      toast.success(scheduleAt ? "Upload scheduled" : "Upload queued")
      setConfirmOpen(false)
      await load()
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Upload failed")
    }
  }

  function askUpload(clipId: string) {
    if (privacy === "public" && !status?.settings.hasConfirmedFirstPublic) {
      setPendingClip(clipId)
      setConfirmOpen(true)
      return
    }
    void upload(clipId, privacy === "public")
  }

  if (error && !status) return <p className="border border-destructive bg-destructive/10 px-4 py-3 font-mono text-xs text-destructive">{error}</p>
  if (!status) return <PageSkeleton cards={3} />

  const quotaWidth = Math.min(100, (status.quota.used / Math.max(1, status.quota.limit)) * 100)

  return (
    <div className="animate-rise space-y-5">
      <header className="border-b border-border pb-4">
        <p className="font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
          Publishing
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight md:text-4xl">
          Publishing
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Uploads use your own Google Cloud project. An unverified app can be limited to private videos until Google reviews it. Default privacy stays private.
        </p>
      </header>
      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle>{status.connected ? status.channelTitle || "Connected channel" : "YouTube is not connected"}</CardTitle>
          <CardDescription>
            Quota today: {status.quota.used.toLocaleString()} / {status.quota.limit.toLocaleString()} units. One upload costs 1,600.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {connectError && !status.connected ? (
            <p role="alert" className="border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {connectError}
            </p>
          ) : null}
          <div className="h-2.5 overflow-hidden border border-border bg-muted">
            <div className="h-full bg-primary transition-all" style={{ width: `${quotaWidth}%` }} />
          </div>
          <div className="flex flex-wrap gap-2">
            {!status.connected && <Button onClick={connect}>Connect YouTube</Button>}
            {status.connected && (
              <Button
                variant="outline"
                onClick={async () => {
                  await api("/api/youtube/disconnect", { method: "POST" })
                  toast.success("Disconnected")
                  await load()
                }}
              >
                Disconnect
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle>Approved clips</CardTitle>
          <CardDescription>Public uploads ask the first time, even if you came here on purpose.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select value={privacy} onValueChange={(value) => setPrivacy(value || "private")}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="private">Private</SelectItem>
                <SelectItem value="unlisted">Unlisted</SelectItem>
                <SelectItem value="public">Public</SelectItem>
              </SelectContent>
            </Select>
            <DateTimePicker value={scheduleAt} onChange={setScheduleAt} placeholder="Upload now, or pick a time" />
          </div>
          {clips.length === 0 && <p className="text-sm text-muted-foreground">Approve a rendered clip in the library first.</p>}
          {clips.map((clip) => (
            <div key={clip.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <p className="font-medium">{clip.title}</p>
              <Button size="sm" onClick={() => askUpload(clip.id)}>
                {scheduleAt ? "Schedule" : "Upload now"}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle>History</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {status.uploads.length === 0 && <p className="text-sm text-muted-foreground">No uploads yet.</p>}
          {status.uploads.map((upload) => (
            <div key={upload.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-border/60 pt-3 first:border-t-0 first:pt-0">
              <div>
                <p className="font-medium">{upload.title}</p>
                <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                  {upload.privacy}
                  {upload.youtubeVideoId ? ` · ${upload.youtubeVideoId}` : ""}
                  {upload.error ? ` · ${upload.error}` : ""}
                </p>
              </div>
              <Badge variant="outline">{upload.status}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish this Short publicly?</DialogTitle>
            <DialogDescription>
              This is the first public upload from Cleepsy. It will be visible to anyone if YouTube accepts a public privacy status. Unverified apps are often forced to stay private.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button
              onClick={() => {
                if (pendingClip) void upload(pendingClip, true)
              }}
            >
              Confirm public upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
