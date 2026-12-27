"use client"

import { Copy, Download, ExternalLink, Loader2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { ApiError, api, formatClock } from "@/components/format"
import { UpgradePanel } from "@/components/upgrade-panel"
import { startAdaptivePoll } from "@/lib/client/poll"
import { localClipMediaUrl, localMediaBase } from "@/lib/client/media-url"
import { formatStudioDescription } from "@/lib/youtube/studio"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/page"
import { Textarea } from "@/components/ui/textarea"

type Scores = {
  hook?: number
  payoff?: number
  commentary?: number
  energy?: number
  scene?: number
  fit?: number
  boundary?: number
  total?: number
  energyMeasured?: boolean
  sceneMeasured?: boolean
}

type ClipUpload = {
  id: string
  platform?: string
  status: string
  youtubeVideoId: string
  privacy: string
  error: string
  scheduledAt: string | null
  publishAt: string | null
}

type ClipJob = {
  id: string
  type: string
  status: string
  progress: number
  message: string
  nextRunAt?: string | null
  payloadJson?: string
}

type Clip = {
  id: string
  title: string
  description: string
  hashtags: string[]
  startSec: number
  endSec: number
  status: string
  confidence: number
  scores: Scores
  reason: string
  engine: string
  outputKey: string
  error: string
  sourceTitle: string
  uploads?: ClipUpload[]
  jobs?: ClipJob[]
}

const SCORE_LABELS: { key: keyof Scores; label: string }[] = [
  { key: "hook", label: "Hook" },
  { key: "payoff", label: "Payoff" },
  { key: "commentary", label: "Speech" },
  { key: "energy", label: "Energy" },
  { key: "scene", label: "Scene" },
  { key: "fit", label: "Length" },
  { key: "boundary", label: "Edges" },
]

function isClipCompleted(clip: Clip): boolean {
  const yt = clip.uploads?.find(
    (u) => !u.platform || u.platform === "youtube" || u.platform === "youtube_studio",
  )
  const ig = clip.uploads?.find(
    (u) => u.platform === "instagram" || u.platform === "instagram_manual",
  )
  const ytDone = yt?.status === "uploaded" || Boolean(yt?.youtubeVideoId)
  const igDone = ig?.status === "uploaded" || Boolean(ig?.youtubeVideoId)
  return ytDone && igDone
}

export function LibraryPage({ view = "active" }: { view?: "active" | "completed" } = {}) {
  const [clips, setClips] = useState<Clip[]>([])
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [queuedUploadIds, setQueuedUploadIds] = useState<Record<string, boolean>>({})
  const [confirmUploadClipId, setConfirmUploadClipId] = useState<string | null>(null)
  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const dirtyIdsRef = useRef<Set<string>>(new Set())
  const [bridgeBase, setBridgeBase] = useState("")
  const [nowMs, setNowMs] = useState(0)

  const pollRef = useRef<ReturnType<typeof startAdaptivePoll> | null>(null)

  async function clipApi<T>(path: string, init?: RequestInit): Promise<T> {
    if (!bridgeBase) return api<T>(path, init)
    const response = await fetch(`${bridgeBase}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(init?.headers || {}) },
    })
    const data = (await response.json().catch(() => ({}))) as T & { error?: string }
    if (!response.ok) throw new ApiError(response.status, data.error || `Request failed (${response.status})`)
    return data
  }

  async function load(): Promise<{ active: boolean; ok: boolean }> {
    try {
      let body = await api<{ clips: Clip[] }>("/api/clips")
      let nextBridgeBase = ""
      // When viewing the hosted Vercel UI with no cloud clips yet, fall back to
      // the local Mac server so imported, scheduled, and uploaded videos appear here too.
      if (body.clips.length === 0 && typeof window !== "undefined") {
        const host = window.location.hostname
        if (host !== "127.0.0.1" && host !== "localhost") {
          try {
            const res = await fetch(`${localMediaBase()}/api/clips`)
            if (res.ok) {
              const localBody = (await res.json()) as { clips?: Clip[] }
              if (Array.isArray(localBody.clips) && localBody.clips.length > 0) {
                body = { clips: localBody.clips }
                nextBridgeBase = localMediaBase()
              }
            }
          } catch {
            /* local server not running */
          }
        }
      }
      setBridgeBase(nextBridgeBase)
      setNowMs(Date.now())
      setClips((previous) =>
        body.clips.map((serverClip) => {
          if (!dirtyIdsRef.current.has(serverClip.id)) return serverClip
          const local = previous.find((c) => c.id === serverClip.id)
          if (!local) return serverClip
          return {
            ...serverClip,
            title: local.title,
            description: local.description,
            hashtags: local.hashtags,
            startSec: local.startSec,
            endSec: local.endSec,
          }
        }),
      )
      setQueuedUploadIds((prev) => {
        const next = { ...prev }
        let changed = false
        for (const id of Object.keys(next)) {
          const clip = body.clips.find((c) => c.id === id)
          const latestUpload = clip?.uploads?.[0]
          const hasUploadJob = clip?.jobs?.some((j) => j.type === "upload_youtube")
          if (
            !clip ||
            clip.status === "published" ||
            clip.status === "uploaded" ||
            latestUpload?.status === "uploaded" ||
            latestUpload?.status === "scheduled" ||
            latestUpload?.status === "failed" ||
            Boolean(latestUpload?.youtubeVideoId)
          ) {
            delete next[id]
            changed = true
          } else if (hasUploadJob || latestUpload?.status === "uploading") {
            delete next[id]
            changed = true
          }
        }
        return changed ? next : prev
      })
      setError("")
      const active = body.clips.some((clip) => {
        const latestUpload = clip.uploads?.[0]
        return (
          clip.status === "rendering" ||
          Boolean(clip.jobs?.some((job) => job.status === "pending" || job.status === "running")) ||
          latestUpload?.status === "pending" ||
          latestUpload?.status === "uploading"
        )
      })
      if (active) pollRef.current?.wake()
      return { active, ok: true }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load clips")
      return { active: false, ok: false }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const poll = startAdaptivePoll(() => load(), {
      activeMs: 4_000,
      idleMs: 30_000,
      maxBackoffMs: 60_000,
    })
    pollRef.current = poll
    return () => {
      pollRef.current = null
      poll.stop()
    }
  }, [])

  async function save(clip: Clip) {
    try {
      await clipApi(`/api/clips/${clip.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: clip.title,
          description: clip.description,
          hashtags: clip.hashtags,
          startSec: clip.startSec,
          endSec: clip.endSec,
        }),
      })
      dirtyIdsRef.current.delete(clip.id)
      toast.success("Clip saved")
      await load()
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Save failed")
    }
  }

  async function saveMetadata(clip: Clip) {
    await clipApi(`/api/clips/${clip.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: clip.title,
        description: clip.description,
        hashtags: clip.hashtags,
      }),
    })
    dirtyIdsRef.current.delete(clip.id)
  }

  async function uploadNow(clip: Clip, confirmPublic = false) {
    setBusyId(clip.id)
    try {
      await saveMetadata(clip)
      const response = await fetch(`${bridgeBase}/api/youtube/upload`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clipId: clip.id, confirmPublic }),
      })
      const body = (await response.json().catch(() => ({}))) as { error?: string; created?: boolean }
      if (response.status === 409 && /confirm/i.test(body.error || "")) {
        setConfirmUploadClipId(clip.id)
        return
      }
      if (!response.ok) throw new Error(body.error || "Upload failed")
      setConfirmUploadClipId(null)
      setQueuedUploadIds((prev) => ({ ...prev, [clip.id]: true }))
      toast.success(body.created === false ? "Upload already queued" : "Upload queued — uploading to YouTube…")
      await load()
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Upload failed")
    } finally {
      setBusyId(null)
    }
  }

  async function postInstagramNow(clip: Clip) {
    setBusyId(clip.id)
    try {
      // Only save edits if the clip isn't locked by an existing YouTube publish.
      if (dirtyIdsRef.current.has(clip.id) && clip.status !== "published" && clip.status !== "uploaded") {
        await saveMetadata(clip)
      }
      const body = await clipApi<{ created?: boolean }>("/api/instagram/upload", {
        method: "POST",
        body: JSON.stringify({ clipId: clip.id, shareToFeed: true }),
      })
      toast.success(body.created === false ? "Instagram Reel already queued" : "Instagram Reel queued — publishing…")
      await load()
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Instagram upload failed")
    } finally {
      setBusyId(null)
    }
  }

  function update(id: string, patch: Partial<Clip>) {
    dirtyIdsRef.current.add(id)
    setClips((current) => current.map((clip) => (clip.id === id ? { ...clip, ...patch } : clip)))
  }

  if (loading) {
    return (
      <div className="animate-rise space-y-5" aria-busy="true" aria-label="Loading library">
        <div className="space-y-2 border-b border-border pb-4">
          <Skeleton className="h-3.5 w-16" />
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>
        {Array.from({ length: 2 }, (_, index) => (
          <div key={index} className="grid gap-5 border border-border bg-card p-5 lg:grid-cols-[260px_1fr]">
            <Skeleton className="aspect-[9/16] w-full" />
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-10 w-2/3" />
              <div className="grid grid-cols-4 gap-3 pt-2">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            </div>
          </div>
        ))}
      </div>
    )
  }
  if (error) return <p className="border border-destructive bg-destructive/10 px-4 py-3 font-mono text-xs text-destructive">{error}</p>

  const visibleClips = clips.filter((clip) =>
    view === "completed" ? isClipCompleted(clip) : !isClipCompleted(clip),
  )

  return (
    <div className="animate-rise space-y-5">
      <header className="border-b border-border pb-4">
        <p className="font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
          {view === "completed" ? "Completed" : "Library"}
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight md:text-4xl">
          {view === "completed" ? "Completed videos" : "Clip library"}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          {view === "completed"
            ? "Videos already published to both YouTube and Instagram."
            : "Review, edit, schedule, and publish your clips. Once a video is uploaded to both YouTube and Instagram, it moves automatically to Completed."}
        </p>
      </header>
      {visibleClips.length === 0 && (
        <Card>
          <CardContent className="text-sm text-muted-foreground">
            {view === "completed"
              ? "No videos have been published to both YouTube and Instagram yet."
              : "No clips waiting to be published. Import more from Create."}
          </CardContent>
        </Card>
      )}
      <div className="grid gap-5">
        {visibleClips.map((clip) => {
          const ytUpload = clip.uploads?.find(
            (u) => !u.platform || u.platform === "youtube" || u.platform === "youtube_studio",
          )
          const igUpload = clip.uploads?.find(
            (u) => u.platform === "instagram" || u.platform === "instagram_manual",
          )
          const latestUpload = ytUpload ?? clip.uploads?.[0]
          const activeUploadJob = clip.jobs?.find((j) => j.type === "upload_youtube")
          const activeIgJob = clip.jobs?.find((j) => j.type === "upload_instagram")
          const activeRenderJob = clip.jobs?.find((j) => j.type === "render_clip")
          const isYtPublished =
            ytUpload?.status === "uploaded" ||
            ytUpload?.status === "scheduled" ||
            Boolean(ytUpload?.youtubeVideoId)
          const isIgPublished =
            igUpload?.status === "uploaded" ||
            igUpload?.status === "scheduled" ||
            Boolean(igUpload?.youtubeVideoId)
          const isPublished =
            clip.status === "published" || clip.status === "uploaded" || isYtPublished
          const hasScores = SCORE_LABELS.some((item) => clip.scores?.[item.key] !== undefined && clip.scores?.[item.key] !== null)

          const ytScheduledIso =
            ytUpload?.publishAt || ytUpload?.scheduledAt || activeUploadJob?.nextRunAt || null
          const igScheduledIso =
            igUpload?.publishAt || igUpload?.scheduledAt || activeIgJob?.nextRunAt || null
          const ytStatusLabel = isYtPublished
            ? ytUpload?.status === "scheduled"
              ? `Scheduled${ytScheduledIso ? ` · ${new Date(ytScheduledIso).toLocaleString()}` : ""}`
              : "Uploaded"
            : activeUploadJob
              ? ytScheduledIso && new Date(ytScheduledIso).getTime() > nowMs + 60_000
                ? `Scheduled · ${new Date(ytScheduledIso).toLocaleString()}`
                : "Uploading / Queued"
              : "Not uploaded"
          const igStatusLabel = isIgPublished
            ? igUpload?.status === "scheduled"
              ? `Scheduled${igScheduledIso ? ` · ${new Date(igScheduledIso).toLocaleString()}` : ""}`
              : "Uploaded"
            : activeIgJob
              ? igScheduledIso && new Date(igScheduledIso).getTime() > nowMs + 60_000
                ? `Scheduled · ${new Date(igScheduledIso).toLocaleString()}`
                : "Uploading / Queued"
              : "Not uploaded"
          const scheduledIso = ytScheduledIso || igScheduledIso || null
          const scheduledLabel = scheduledIso ? new Date(scheduledIso).toLocaleString() : ""
          const isUploading =
            !isPublished &&
            (latestUpload?.status === "pending" ||
              latestUpload?.status === "uploading" ||
              Boolean(activeUploadJob) ||
              Boolean(queuedUploadIds[clip.id]))
          const isRendering = !isPublished && (clip.status === "rendering" || Boolean(activeRenderJob))
          const isLocked = isPublished || isUploading
          const isApproved = clip.status === "approved"
          return (
          <Card key={clip.id}>
            <CardHeader className="border-b border-border pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{clip.sourceTitle}</CardTitle>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">{clip.status}</Badge>
                  <Badge variant="secondary">{clip.engine}</Badge>
                  <Badge variant={isYtPublished ? "secondary" : activeUploadJob ? "outline" : "outline"} className={isYtPublished ? "border-primary/40 text-primary" : "text-muted-foreground"}>
                    YT: {ytStatusLabel}
                  </Badge>
                  <Badge variant={isIgPublished ? "secondary" : activeIgJob ? "outline" : "outline"} className={isIgPublished ? "border-primary/40 text-primary" : "text-muted-foreground"}>
                    IG: {igStatusLabel}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 p-4 lg:grid-cols-[190px_1fr]">
              <div className="border border-border bg-black p-1">
                {clip.outputKey ? (
                  <video
                    className="aspect-[9/16] max-h-[340px] w-full bg-black object-cover"
                    controls
                    playsInline
                    src={`/api/media/clips/${clip.id}`}
                    onError={(event) => {
                      const el = event.currentTarget
                      if (el.dataset.localFallback === "1") return
                      const fallback = localClipMediaUrl(clip.id)
                      if (!fallback) return
                      el.dataset.localFallback = "1"
                      el.src = fallback
                      el.load()
                    }}
                  />
                ) : (
                  <div className="flex aspect-[9/16] max-h-[340px] items-center justify-center bg-muted px-3 text-center font-mono text-xs text-muted-foreground">
                    {clip.status === "failed" ? clip.error || "Render failed" : "Render in progress or not started"}
                  </div>
                )}
              </div>
              <div className="space-y-2.5">
                <Input
                  value={clip.title}
                  disabled={isLocked}
                  onChange={(event) => update(clip.id, { title: event.target.value })}
                />
                <Textarea
                  rows={3}
                  className="min-h-20 max-h-40 resize-y overflow-y-auto"
                  value={clip.description}
                  disabled={isLocked}
                  onChange={(event) => update(clip.id, { description: event.target.value })}
                />
                <Input
                  value={clip.hashtags.join(" ")}
                  disabled={isLocked}
                  onChange={(event) => update(clip.id, { hashtags: event.target.value.split(/\s+/).filter(Boolean) })}
                />
                {hasScores ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <LabelledNumber
                        label="Start (sec)"
                        value={clip.startSec}
                        disabled={isLocked}
                        onChange={(startSec) => update(clip.id, { startSec })}
                      />
                      <LabelledNumber
                        label="End (sec)"
                        value={clip.endSec}
                        disabled={isLocked}
                        onChange={(endSec) => update(clip.id, { endSec })}
                      />
                    </div>
                    <p className="border-l-2 border-primary pl-2.5 font-mono text-[11px] text-muted-foreground">
                      {formatClock(clip.startSec)}–{formatClock(clip.endSec)} · confidence {Math.round(clip.confidence * 100)}% · {clip.reason}
                    </p>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 border border-border bg-muted/35 p-3 sm:grid-cols-4">
                      {SCORE_LABELS.map((item) => (
                        <div key={item.key}>
                          <div className="mb-1 flex justify-between font-mono text-[10px] tracking-[0.06em] text-muted-foreground uppercase">
                            <span>{item.label}</span>
                            <span className="tabular-nums text-foreground">{clip.scores[item.key] ?? "–"}</span>
                          </div>
                          <div className="h-1.5 overflow-hidden border border-border bg-background">
                            <div className="h-full bg-primary" style={{ width: `${Number(clip.scores[item.key] ?? 0)}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                    {!clip.scores.energyMeasured && <p className="font-mono text-[11px] text-muted-foreground">Energy was not measured, so that bar stays neutral at 50.</p>}
                  </>
                ) : (
                  <p className="border-l-2 border-primary pl-2.5 font-mono text-[11px] text-muted-foreground">
                    {formatClock(clip.startSec)}–{formatClock(clip.endSec)} · {clip.reason}
                  </p>
                )}
                {scheduledLabel ? (
                  <p className="border border-primary/40 bg-primary/10 px-2.5 py-1.5 font-mono text-[11px] text-primary">
                    Publishes at: {scheduledLabel}
                  </p>
                ) : null}
                {!isIgPublished && !activeIgJob && igUpload?.status === "failed" && igUpload.error ? (
                  <p className="border border-destructive/50 bg-destructive/10 px-3 py-2 font-mono text-[11px] text-destructive">
                    Last Instagram upload failed: {igUpload.error}
                  </p>
                ) : null}
                {!isPublished && !isUploading && latestUpload?.status === "failed" && latestUpload.error ? (
                  <p className="border border-destructive/50 bg-destructive/10 px-3 py-2 font-mono text-[11px] text-destructive">
                    Last upload failed: {latestUpload.error}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {isPublished ? (
                    <>
                      <span className="border border-primary/40 bg-primary/10 px-2.5 py-1 font-mono text-[11px] font-semibold tracking-[0.06em] text-primary uppercase">
                        {latestUpload?.status === "scheduled" ? "Scheduled on YouTube" : "Published on YouTube"}
                      </span>
                      {latestUpload?.youtubeVideoId ? (
                        <a
                          href={`https://youtube.com/shorts/${latestUpload.youtubeVideoId}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center gap-1.5 border border-border px-2.5 font-mono text-[11px] font-semibold tracking-[0.06em] uppercase hover:border-foreground/50"
                        >
                          View Short
                          <ExternalLink className="size-3" />
                        </a>
                      ) : null}
                    </>
                  ) : isUploading ? (
                    <span className="inline-flex h-8 items-center gap-2 border border-primary/40 bg-primary/10 px-3 font-mono text-[11px] font-semibold tracking-[0.06em] text-primary uppercase">
                      <Loader2 className="size-3.5 animate-spin" />
                      {activeUploadJob?.progress ? `Uploading (${activeUploadJob.progress}%)…` : "Uploading to YouTube…"}
                    </span>
                  ) : (
                    <>
                      <Button size="sm" disabled={busyId === clip.id || isRendering} onClick={() => save(clip)}>Save</Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyId === clip.id || isRendering}
                        onClick={async () => {
                          setBusyId(clip.id)
                          try {
                            await save(clip)
                            await clipApi(`/api/clips/${clip.id}/render`, { method: "POST" })
                            toast.success("Render queued")
                            await load()
                          } catch (reason) {
                            if (reason instanceof ApiError && reason.status === 402) {
                              setUpgradeOpen(true)
                            }
                            toast.error(reason instanceof Error ? reason.message : "Regenerate failed")
                          } finally {
                            setBusyId(null)
                          }
                        }}
                      >
                        {isRendering ? "Rendering…" : "Regenerate"}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!clip.outputKey || isApproved || isRendering || busyId === clip.id}
                        onClick={async () => {
                          setBusyId(clip.id)
                          try {
                            await clipApi(`/api/clips/${clip.id}/approve`, { method: "POST" })
                            toast.success("Approved")
                            await load()
                          } catch (reason) {
                            toast.error(reason instanceof Error ? reason.message : "Approve failed")
                          } finally {
                            setBusyId(null)
                          }
                        }}
                      >
                        {isApproved ? "Approved" : "Approve"}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!clip.outputKey || isRendering || busyId === clip.id}
                        onClick={() => void uploadNow(clip, false)}
                      >
                        {busyId === clip.id ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" />
                            Uploading…
                          </>
                        ) : (
                          "Upload YT"
                        )}
                      </Button>
                    </>
                  )}
                  {clip.outputKey && !isIgPublished ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isRendering || busyId === clip.id || Boolean(activeIgJob)}
                      onClick={() => void postInstagramNow(clip)}
                    >
                      {activeIgJob ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" />
                          Posting IG…
                        </>
                      ) : (
                        "Post to IG"
                      )}
                    </Button>
                  ) : null}
                  {clip.outputKey ? (
                    <>
                      <a
                        href={`${bridgeBase}/api/media/clips/${clip.id}?download=1`}
                        download
                        className="inline-flex h-8 items-center gap-1.5 border border-border px-2.5 font-mono text-[11px] font-semibold tracking-[0.06em] uppercase hover:border-foreground/50"
                      >
                        <Download className="size-3" />
                        Download MP4
                      </a>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const desc = formatStudioDescription(clip.description, clip.hashtags)
                          const full = desc ? `${clip.title}\n\n${desc}` : clip.title
                          try {
                            await navigator.clipboard.writeText(full)
                            toast.success("Title and description copied")
                          } catch {
                            toast.error("Could not copy clip details")
                          }
                        }}
                      >
                        <Copy className="size-3" />
                        Copy details
                      </Button>
                    </>
                  ) : null}
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busyId === clip.id}
                    onClick={async () => {
                      setBusyId(clip.id)
                      try {
                        await clipApi(`/api/clips/${clip.id}`, { method: "DELETE" })
                        toast.success("Deleted locally")
                        await load()
                      } catch (reason) {
                        toast.error(reason instanceof Error ? reason.message : "Delete failed")
                      } finally {
                        setBusyId(null)
                      }
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
          )
        })}
      </div>
      <Dialog open={upgradeOpen} onOpenChange={setUpgradeOpen}>
        <DialogContent className="sm:max-w-lg">
          <UpgradePanel
            title="Free reel limit reached"
            description="Your free plan includes 1 rendered reel. Upgrade to Pro or apply a hack code for unlimited reels."
            onUnlocked={async () => {
              setUpgradeOpen(false)
              await load()
            }}
          />
        </DialogContent>
      </Dialog>
      <Dialog open={confirmUploadClipId !== null} onOpenChange={(open) => !open && setConfirmUploadClipId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm first public upload</DialogTitle>
            <DialogDescription>
              Your default YouTube privacy is public. This queues the Short directly to your connected channel.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmUploadClipId(null)}>Cancel</Button>
            <Button
              onClick={() => {
                const clip = clips.find((c) => c.id === confirmUploadClipId)
                setConfirmUploadClipId(null)
                if (clip) void uploadNow(clip, true)
              }}
            >
              Upload public Short
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function LabelledNumber({ label, value, disabled, onChange }: { label: string; value: number; disabled?: boolean; onChange: (value: number) => void }) {
  return (
    <label className="space-y-1.5 text-[13px] font-medium text-muted-foreground">
      {label}
      <Input type="number" step="0.1" disabled={disabled} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  )
}
