"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { CheckCircle2, Clock, FolderOpen, Loader2, RefreshCw } from "lucide-react"
import { toast } from "sonner"

import { api } from "@/components/format"
import { WorkerControl } from "@/components/worker-control"
import { localMediaBase } from "@/lib/client/media-url"
import { buildDailySlots } from "@/lib/import/schedule"

function localFolderBase(): string {
  if (typeof window === "undefined") return ""
  const host = window.location.hostname
  if (host === "127.0.0.1" || host === "localhost") return ""
  return localMediaBase()
}

async function folderApi<T>(path: string, init?: RequestInit): Promise<T> {
  const base = localFolderBase()
  if (!base) return api<T>(path, init)
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers || {}) },
  })
  const data = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
  return data
}
import { startAdaptivePoll } from "@/lib/client/poll"
import { uploadSourceVideo } from "@/lib/client/upload-video"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"

const PERMISSION = "I own this video or have permission to reuse it. Cleepsy will not try to bypass DRM or access controls."
const DEFAULT_FOLDERS = ["~/Downloads/reel-videos"]

type Job = { id: string; status: string; progress: number; message: string; error: string; type: string; sourceVideoId?: string | null }
type FolderItem = {
  filePath: string
  fileName: string
  folderName: string
  sizeBytes: number
  title: string
  description: string
  hashtags: string[]
  captionPath: string | null
  coverPath: string | null
  alreadyImported: boolean
  rootFolder: string
}

const SOURCE_JOBS = new Set(["import_youtube", "process_video"])
const ACTIVE = new Set(["pending", "running"])

function formatMb(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function folderLabel(rawPath: string) {
  const parts = rawPath.replace(/\/+$/, "").split("/")
  return parts[parts.length - 1] || rawPath
}

export function CreatePage() {
  const [url, setUrl] = useState("")
  const [allowedUrl, setAllowedUrl] = useState(false)
  const [allowedFile, setAllowedFile] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const [videoId, setVideoId] = useState("")
  const [busy, setBusy] = useState(false)
  const [clips, setClips] = useState(0)
  const [styles, setStyles] = useState<{ id: string; name: string; isDefault: boolean; summary: string }[]>([])
  const [styleId, setStyleId] = useState("")
  const [title, setTitle] = useState("")

  // Local folder auto-import & grid state
  const [folderPath, setFolderPath] = useState(DEFAULT_FOLDERS[0])
  const [folderItems, setFolderItems] = useState<FolderItem[]>([])
  const [folderFilter, setFolderFilter] = useState<string>("all")
  const [selectedPaths, setSelectedPaths] = useState<Record<string, boolean>>({})
  const [folderMode, setFolderMode] = useState<"ready" | "clip">("ready")
  const [autoApproveFolder, setAutoApproveFolder] = useState(true)
  const [allowedFolder, setAllowedFolder] = useState(false)
  const [scanningFolder, setScanningFolder] = useState(false)
  const [importingFolder, setImportingFolder] = useState(false)
  const [folderError, setFolderError] = useState("")
  const [activeItem, setActiveItem] = useState<FolderItem | null>(null)
  const [activeScheduleAt, setActiveScheduleAt] = useState("")
  const [activePrivacy, setActivePrivacy] = useState<"public" | "private" | "unlisted">("public")
  const [activeTargetYt, setActiveTargetYt] = useState(true)
  const [activeTargetIg, setActiveTargetIg] = useState(true)
  const [activeBusy, setActiveBusy] = useState(false)
  const [autoScheduling, setAutoScheduling] = useState(false)
  const [syncingStatus, setSyncingStatus] = useState(false)
  const [syncMap, setSyncMap] = useState<
    Record<
      string,
      {
        imported: boolean
        clipId?: string
        youtube: { uploaded: boolean; videoId?: string; url?: string; matchedBy?: string }
        instagram: { uploaded: boolean; mediaId?: string; permalink?: string; matchedBy?: string }
      }
    >
  >({})

  useEffect(() => {
    let alive = true
    api<{ jobs: Job[] }>("/api/jobs")
      .then((body) => {
        const running = body.jobs.find((item) => SOURCE_JOBS.has(item.type) && ACTIVE.has(item.status) && item.sourceVideoId)
        if (!alive || !running?.sourceVideoId) return
        setJob((current) => current ?? running)
        setVideoId((current) => current || running.sourceVideoId || "")
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    api<{ styles: { id: string; name: string; isDefault: boolean; profile: { summary: string } }[] }>("/api/styles")
      .then((body) => {
        setStyles(body.styles.map((style) => ({ id: style.id, name: style.name, isDefault: style.isDefault, summary: style.profile.summary })))
        setStyleId(body.styles.find((style) => style.isDefault)?.id ?? "none")
      })
      .catch(() => setStyleId("none"))
  }, [])

  // Auto-scan the configured local folders on load (silently ignored when running on Vercel serverless).
  useEffect(() => {
    let alive = true
    setScanningFolder(true)
    Promise.allSettled(
      DEFAULT_FOLDERS.map((dir) =>
        folderApi<{ folderPath: string; items: Omit<FolderItem, "rootFolder">[] }>(
          `/api/videos/local-folder?path=${encodeURIComponent(dir)}`,
        ).then((res) => res.items.map((item) => ({ ...item, rootFolder: res.folderPath }))),
      ),
    )
      .then((results) => {
        if (!alive) return
        const combined: FolderItem[] = []
        let anyRejected = false
        for (const r of results) {
          if (r.status === "fulfilled") combined.push(...r.value)
          else anyRejected = true
        }
        if (combined.length > 0) {
          setFolderItems(combined)
          setSelectedPaths((prev) => {
            const next = { ...prev }
            for (const item of combined) {
              if (!item.alreadyImported && !(item.filePath in next)) {
                next[item.filePath] = false
              }
            }
            return next
          })
        } else if (anyRejected && localFolderBase()) {
          setFolderError(
            "Local folder bridge offline — make sure `npm run dev` is running on your Mac (http://127.0.0.1:43123) to load ~/Downloads/reel-videos here.",
          )
        }
      })
      .finally(() => {
        if (alive) setScanningFolder(false)
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const handingOver = job?.type === "import_youtube" && job.status === "succeeded"
    if (!job || job.id === "uploading" || (!ACTIVE.has(job.status) && !handingOver)) return
    const poll = startAdaptivePoll(
      async () => {
        let ok = true
        try {
          const body = await api<{ job: Job }>(`/api/jobs/${job.id}`)
          setJob(body.job)
        } catch (error) {
          ok = false
          toast.error(error instanceof Error ? error.message : "Could not check job status")
        }
        if (videoId) {
          try {
            const body = await api<{ video: { title: string; clips: unknown[]; jobs: Job[] } }>(`/api/videos/${videoId}`)
            setClips(body.video.clips.length)
            setTitle(body.video.title)
            const active = body.video.jobs.find((item) => ACTIVE.has(item.status))
            const processed = body.video.jobs.find((item) => item.type === "process_video")
            if (active && active.id !== job.id) setJob(active)
            else if (!active && handingOver && processed) setJob(processed)
          } catch {
            ok = false
          }
        }
        return { active: true, ok }
      },
      { activeMs: 3_000, idleMs: 3_000, maxBackoffMs: 30_000, immediate: false },
    )
    return () => poll.stop()
  }, [job, videoId])

  async function importUrl() {
    setBusy(true)
    try {
      const body = await api<{ videoId: string; jobId: string }>("/api/videos/import", {
        method: "POST",
        body: JSON.stringify({ url, permissionConfirmed: allowedUrl, styleId: styleId || "none" }),
      })
      setVideoId(body.videoId)
      setJob({ id: body.jobId, status: "pending", progress: 0, message: "Queued", error: "", type: "import_youtube" })
      toast.success("Download queued")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import failed")
    } finally {
      setBusy(false)
    }
  }

  async function uploadFile() {
    if (!file) return
    setBusy(true)
    try {
      const data = await uploadSourceVideo(file, styleId || "none", (pct) => {
        setJob({
          id: "uploading",
          status: "running",
          progress: Math.round(pct * 100),
          message: `Uploading video (${Math.round(pct * 100)}%)`,
          error: "",
          type: "process_video",
        })
      })
      setVideoId(data.videoId)
      setJob({ id: data.jobId, status: "pending", progress: 0, message: "Queued", error: "", type: "process_video" })
      toast.success("File stored. Transcription is queued.")
    } catch (error) {
      setJob((current) => (current?.id === "uploading" ? null : current))
      toast.error(error instanceof Error ? error.message : "Upload failed")
    } finally {
      setBusy(false)
    }
  }

  async function scanFolder(overridePath?: string) {
    const target = (overridePath ?? folderPath).trim()
    if (!target) return
    setScanningFolder(true)
    setFolderError("")
    try {
      const body = await folderApi<{ folderPath: string; items: Omit<FolderItem, "rootFolder">[] }>(
        `/api/videos/local-folder?path=${encodeURIComponent(target)}`,
      )
      setFolderPath(body.folderPath)
      const incoming = body.items.map((item) => ({ ...item, rootFolder: body.folderPath }))
      setFolderItems((prev) => {
        const others = prev.filter((item) => item.rootFolder !== body.folderPath)
        return [...others, ...incoming]
      })
      setFolderFilter(body.folderPath)
      if (incoming.length === 0) toast.info("No video files found in that folder.")
      else toast.success(`Loaded ${incoming.length} video${incoming.length === 1 ? "" : "s"} from ${folderLabel(body.folderPath)}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not scan folder"
      setFolderError(message)
      toast.error(message)
    } finally {
      setScanningFolder(false)
    }
  }

  async function importFolder() {
    const chosen = folderItems.filter((item) => selectedPaths[item.filePath] && !item.alreadyImported)
    if (chosen.length === 0) {
      toast.error("Select at least one video to import.")
      return
    }
    setImportingFolder(true)
    try {
      // Group selected items by rootFolder so each API call stays scoped cleanly.
      const byRoot = new Map<string, string[]>()
      for (const item of chosen) {
        const list = byRoot.get(item.rootFolder) ?? []
        list.push(item.filePath)
        byRoot.set(item.rootFolder, list)
      }
      let totalCount = 0
      for (const [root, filePaths] of byRoot.entries()) {
        const body = await folderApi<{ count: number; mode: string }>("/api/videos/local-folder", {
          method: "POST",
          body: JSON.stringify({
            folderPath: root,
            filePaths,
            mode: folderMode,
            autoApprove: autoApproveFolder,
            permissionConfirmed: allowedFolder,
            styleId: styleId || "none",
          }),
        })
        totalCount += body.count
      }
      toast.success(
        folderMode === "ready"
          ? `Imported ${totalCount} ready-to-publish video${totalCount === 1 ? "" : "s"} → open Publishing to post!`
          : `Queued ${totalCount} video${totalCount === 1 ? "" : "s"} for clipping`,
      )
      setFolderItems((prev) =>
        prev.map((item) => (selectedPaths[item.filePath] ? { ...item, alreadyImported: true } : item)),
      )
      setSelectedPaths({})
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Folder import failed")
    } finally {
      setImportingFolder(false)
    }
  }

  async function publishActiveItem(mode: "now" | "schedule") {
    if (!activeItem) return
    if (!activeTargetYt && !activeTargetIg) {
      toast.error("Select at least YouTube or Instagram.")
      return
    }
    if (mode === "schedule" && !activeScheduleAt) {
      toast.error("Pick a date and time to schedule.")
      return
    }
    setActiveBusy(true)
    try {
      let clipId = ""
      const res = await folderApi<{ imported: { clipId?: string }[] }>("/api/videos/local-folder", {
        method: "POST",
        body: JSON.stringify({
          folderPath: activeItem.rootFolder,
          filePaths: [activeItem.filePath],
          mode: "ready",
          autoApprove: true,
          permissionConfirmed: true,
        }),
      })
      clipId = res.imported?.[0]?.clipId || ""
      if (!clipId) {
        // Already imported — find its clip ID by title
        const lib = await api<{ clips: { id: string; title: string }[] }>("/api/clips")
        clipId = lib.clips.find((c) => c.title === activeItem.title)?.id || ""
      }
      if (!clipId) {
        toast.info("Imported! Open Publishing to schedule or upload.")
        setActiveItem(null)
        return
      }
      const scheduleIso = mode === "schedule" ? new Date(activeScheduleAt).toISOString() : null
      if (activeTargetYt) {
        await api("/api/youtube/upload", {
          method: "POST",
          body: JSON.stringify({
            clipId,
            privacy: activePrivacy,
            scheduleAt: scheduleIso,
            confirmPublic: activePrivacy === "public",
          }),
        })
      }
      if (activeTargetIg) {
        await api("/api/instagram/upload", {
          method: "POST",
          body: JSON.stringify({
            clipId,
            scheduleAt: scheduleIso,
            shareToFeed: true,
          }),
        })
      }
      toast.success(
        mode === "schedule"
          ? `Scheduled for ${new Date(activeScheduleAt).toLocaleString()}!`
          : "Queued for upload!",
      )
      setFolderItems((prev) =>
        prev.map((item) => (item.filePath === activeItem.filePath ? { ...item, alreadyImported: true } : item)),
      )
      setActiveItem(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not queue upload")
    } finally {
      setActiveBusy(false)
    }
  }

  async function autoScheduleTwiceDaily() {
    const selected = folderItems.filter((item) => selectedPaths[item.filePath] && !item.alreadyImported)
    const targets = selected.length > 0 ? selected : visibleItems.filter((item) => !item.alreadyImported)
    if (targets.length === 0) {
      toast.info("No unimported videos left to schedule.")
      return
    }
    setAutoScheduling(true)
    try {
      const slots = buildDailySlots(targets.length, new Date())
      let ytQueued = 0
      let igQueued = 0
      let ytFailed = 0
      let igFailed = 0

      // Import each video as ready & approved and assign its 8:00 AM / 6:30 PM slot.
      for (let i = 0; i < targets.length; i++) {
        const item = targets[i]
        const scheduleIso = slots[i].toISOString()
        const imported = await folderApi<{ imported: { clipId?: string }[] }>("/api/videos/local-folder", {
          method: "POST",
          body: JSON.stringify({
            folderPath: item.rootFolder,
            filePaths: [item.filePath],
            mode: "ready",
            autoApprove: true,
            permissionConfirmed: true,
          }),
        })
        const clipId = imported.imported?.[0]?.clipId
        if (!clipId) continue

        try {
          await api("/api/youtube/upload", {
            method: "POST",
            body: JSON.stringify({ clipId, privacy: "public", scheduleAt: scheduleIso, confirmPublic: true }),
          })
          ytQueued += 1
        } catch {
          ytFailed += 1
        }
        try {
          await api("/api/instagram/upload", {
            method: "POST",
            body: JSON.stringify({ clipId, scheduleAt: scheduleIso, shareToFeed: true }),
          })
          igQueued += 1
        } catch {
          igFailed += 1
        }
      }

      setFolderItems((prev) => {
        const done = new Set(targets.map((t) => t.filePath))
        return prev.map((item) => (done.has(item.filePath) ? { ...item, alreadyImported: true } : item))
      })
      setSelectedPaths({})
      const first = slots[0].toLocaleString()
      const last = slots[slots.length - 1].toLocaleString()
      toast.success(
        `Scheduled ${targets.length} video${targets.length === 1 ? "" : "s"} (4/day: 8 AM · 1 PM · 6:30 PM · 10 PM: ${first} → ${last}). YT: ${ytQueued}, IG: ${igQueued}.`,
      )
      if (ytFailed > 0 && ytQueued === 0) {
        toast.warning("Connect YouTube in Publishing to enable automatic YouTube uploads.")
      }
      if (igFailed > 0 && igQueued === 0) {
        toast.warning("Connect Instagram in Publishing to enable automatic Instagram uploads.")
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Auto-scheduling failed")
    } finally {
      setAutoScheduling(false)
    }
  }

  async function syncUploadedStatuses() {
    if (folderItems.length === 0) return
    setSyncingStatus(true)
    try {
      const body = await folderApi<{
        statuses: typeof syncMap
        counts: { youtubeUploaded: number; instagramUploaded: number; youtubeChecked: number; instagramChecked: number }
        youtubeError?: string
        instagramError?: string
      }>("/api/videos/local-folder/sync-status", {
        method: "POST",
        body: JSON.stringify({
          items: folderItems.map((item) => ({ filePath: item.filePath, title: item.title })),
        }),
      })
      setSyncMap(body.statuses)
      toast.success(
        `Synced! Found ${body.counts.youtubeUploaded} on YouTube & ${body.counts.instagramUploaded} on Instagram.`,
      )
      if (body.youtubeError) toast.warning(`YouTube check: ${body.youtubeError}`)
      if (body.instagramError) toast.warning(`Instagram check: ${body.instagramError}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not sync uploaded status")
    } finally {
      setSyncingStatus(false)
    }
  }

  const rootFolders = useMemo(
    () => Array.from(new Set(folderItems.map((item) => item.rootFolder))),
    [folderItems],
  )
  const visibleItems = useMemo(
    () => (folderFilter === "all" ? folderItems : folderItems.filter((item) => item.rootFolder === folderFilter)),
    [folderItems, folderFilter],
  )
  const selectedFolderCount = folderItems.filter((item) => selectedPaths[item.filePath] && !item.alreadyImported).length

  return (
    <div className="animate-rise space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
            Create
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight md:text-4xl">
            Create clips
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Paste a YouTube link you are allowed to reuse, upload a file, or pick ready-to-publish videos straight from your local folders below.
          </p>
        </div>
        <WorkerControl />
      </header>

      <Card>
        <CardHeader className="border-b border-border pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FolderOpen className="size-4" />
                Local folders
              </CardTitle>
              <CardDescription>
                Auto-loaded grid from your local folders (reads companion <code>caption.txt</code> and <code>cover.png</code>). Select videos to import and post.
              </CardDescription>
            </div>
            {folderItems.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" disabled={syncingStatus} onClick={() => void syncUploadedStatuses()}>
                  {syncingStatus ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                  Sync YT/IG status
                </Button>
                <Badge variant="outline" className="font-mono">
                  {folderItems.length} videos found
                </Badge>
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={folderPath}
              onChange={(event) => setFolderPath(event.target.value)}
              placeholder="~/Downloads/reel-videos"
              className="flex-1 font-mono text-xs"
            />
            <Button variant="outline" disabled={scanningFolder || !folderPath.trim()} onClick={() => void scanFolder()}>
              {scanningFolder ? <Loader2 className="size-4 animate-spin" /> : null}
              Scan folder
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Quick select:</span>
            {DEFAULT_FOLDERS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => void scanFolder(preset)}
                className="cursor-pointer border border-border bg-muted/40 px-2 py-0.5 font-mono text-[11px] hover:border-foreground/50 hover:text-foreground"
              >
                {preset}
              </button>
            ))}
          </div>
          {folderError ? (
            <p className="border border-destructive bg-destructive/10 px-3 py-2 font-mono text-xs text-destructive">
              {folderError}
            </p>
          ) : null}

          {folderItems.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-muted/30 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFolderFilter("all")}
                    className={`cursor-pointer border px-2 py-1 font-mono text-[11px] ${folderFilter === "all" ? "border-foreground bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"
                      }`}
                  >
                    All ({folderItems.length})
                  </button>
                  {rootFolders.map((root) => {
                    const count = folderItems.filter((item) => item.rootFolder === root).length
                    return (
                      <button
                        key={root}
                        type="button"
                        onClick={() => setFolderFilter(root)}
                        className={`cursor-pointer border px-2 py-1 font-mono text-[11px] ${folderFilter === root ? "border-foreground bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"
                          }`}
                      >
                        {folderLabel(root)} ({count})
                      </button>
                    )
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={autoScheduling || visibleItems.filter((item) => !item.alreadyImported).length === 0}
                    onClick={() => void autoScheduleTwiceDaily()}
                    title="Auto-pick selected (or all visible) videos and schedule 4/day at 8:00 AM, 1:00 PM, 6:30 PM & 10:00 PM to both YouTube and Instagram (Public)"
                  >
                    {autoScheduling ? <Loader2 className="size-3.5 animate-spin" /> : <Clock className="size-3.5" />}
                    Auto-schedule 4/day (8 AM · 1 PM · 6:30 PM · 10 PM)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const next = { ...selectedPaths }
                      for (const item of visibleItems) {
                        if (!item.alreadyImported) next[item.filePath] = true
                      }
                      setSelectedPaths(next)
                    }}
                  >
                    Select visible
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSelectedPaths({})}>
                    Clear
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-muted/20 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="folder-mode"
                      checked={folderMode === "ready"}
                      onChange={() => setFolderMode("ready")}
                    />
                    Ready to publish (skip clipping)
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="folder-mode"
                      checked={folderMode === "clip"}
                      onChange={() => setFolderMode("clip")}
                    />
                    Find highlights &amp; clip
                  </label>
                </div>
                {folderMode === "ready" ? (
                  <label className="flex cursor-pointer items-center gap-2">
                    <Checkbox
                      checked={autoApproveFolder}
                      onCheckedChange={(checked) => setAutoApproveFolder(checked === true)}
                    />
                    <span>Auto-approve for Publishing</span>
                  </label>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {visibleItems.map((item) => {
                  const isSelected = Boolean(selectedPaths[item.filePath])
                  return (
                    <div
                      key={item.filePath}
                      onClick={() => {
                        setActiveScheduleAt("")
                        setActiveItem({ ...item })
                      }}
                      className={`group relative flex cursor-pointer flex-col overflow-hidden border transition-colors ${item.alreadyImported
                        ? "border-border bg-muted/30 opacity-85 hover:border-foreground/50"
                        : isSelected
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "border-border bg-card hover:border-foreground/50"
                        }`}
                    >
                      <div className="relative aspect-[9/16] w-full overflow-hidden bg-muted">
                        {item.coverPath ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`${localFolderBase()}/api/videos/local-folder/cover?path=${encodeURIComponent(item.coverPath)}`}
                            alt={item.title}
                            loading="lazy"
                            className="size-full object-cover"
                          />
                        ) : (
                          <div className="flex size-full items-center justify-center p-2 text-center font-mono text-[10px] text-muted-foreground">
                            {item.fileName}
                          </div>
                        )}
                        <div className="absolute top-2 left-2 flex items-center gap-1">
                          {item.alreadyImported ? (
                            <Badge variant="secondary" className="gap-1 bg-background/90 font-mono text-[10px]">
                              <CheckCircle2 className="size-3" />
                              Imported
                            </Badge>
                          ) : (
                            <Checkbox
                              checked={isSelected}
                              className="bg-background/90"
                              onClick={(event) => event.stopPropagation()}
                              onCheckedChange={(checked) =>
                                setSelectedPaths((prev) => ({ ...prev, [item.filePath]: checked === true }))
                              }
                            />
                          )}
                        </div>
                        <Badge
                          variant="outline"
                          className="absolute right-2 bottom-2 bg-background/85 font-mono text-[9.5px]"
                        >
                          {formatMb(item.sizeBytes)}
                        </Badge>
                      </div>
                      <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
                        <p className="line-clamp-2 text-xs font-medium leading-snug">{item.title}</p>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="truncate font-mono text-[10px] text-muted-foreground">
                            {folderLabel(item.rootFolder)}
                          </span>
                          {item.captionPath ? (
                            <Badge variant="outline" className="px-1 py-0 font-mono text-[9px]">
                              caption
                            </Badge>
                          ) : null}
                          {syncMap[item.filePath]?.youtube.uploaded ? (
                            <Badge variant="secondary" className="px-1 py-0 font-mono text-[9px]">
                              YT ✓
                            </Badge>
                          ) : null}
                          {syncMap[item.filePath]?.instagram.uploaded ? (
                            <Badge variant="secondary" className="px-1 py-0 font-mono text-[9px]">
                              IG ✓
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              <Label className="items-start gap-3 border border-border bg-muted/40 p-3">
                <Checkbox
                  checked={allowedFolder}
                  onCheckedChange={(checked) => setAllowedFolder(checked === true)}
                />
                <span className="text-xs leading-5 font-normal text-foreground/85">{PERMISSION}</span>
              </Label>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  disabled={importingFolder || !allowedFolder || selectedFolderCount === 0}
                  onClick={() => void importFolder()}
                >
                  {importingFolder ? <Loader2 className="size-4 animate-spin" /> : null}
                  {folderMode === "ready"
                    ? `Import ${selectedFolderCount} ready video${selectedFolderCount === 1 ? "" : "s"}`
                    : `Queue ${selectedFolderCount} video${selectedFolderCount === 1 ? "" : "s"}`}
                </Button>
                <Link
                  href="/publishing"
                  className="font-mono text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  Open Publishing queue →
                </Link>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <section className="flex flex-wrap items-center gap-x-4 gap-y-2 border border-border bg-card px-4 py-3">
        <label htmlFor="style-pick" className="text-sm font-medium">
          Edit like
        </label>
        <select
          id="style-pick"
          value={styleId}
          onChange={(event) => setStyleId(event.target.value)}
          className="h-9 min-w-48 border border-border bg-background px-2.5 font-mono text-xs outline-none focus-visible:border-foreground"
        >
          <option value="none">No style (Settings defaults)</option>
          {styles.map((style) => (
            <option key={style.id} value={style.id}>
              {style.name}
              {style.isDefault ? " (default)" : ""}
            </option>
          ))}
        </select>
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {styles.find((style) => style.id === styleId)?.summary ||
            (styles.length === 0 ? "Teach Cleepsy your look from Shorts you've made." : "Clip length, captions and branding come from the style.")}
        </p>
        <Link href="/styles" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
          {styles.length === 0 ? "Create a style" : "Manage styles"}
        </Link>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle>YouTube URL</CardTitle>
            <CardDescription>yt-dlp downloads only after you check the box.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
            <Label className="items-start gap-3 border border-border bg-muted/40 p-3">
              <Checkbox checked={allowedUrl} onCheckedChange={(checked) => setAllowedUrl(checked === true)} />
              <span className="text-xs leading-5 font-normal text-foreground/85">{PERMISSION}</span>
            </Label>
            <Button disabled={busy || !allowedUrl || !url.trim()} onClick={importUrl}>
              Download and find moments
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <CardTitle>Local file</CardTitle>
            <CardDescription>Use this when a download fails or the video never lived on YouTube.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Input type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.mkv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            <Label className="items-start gap-3 border border-border bg-muted/40 p-3">
              <Checkbox checked={allowedFile} onCheckedChange={(checked) => setAllowedFile(checked === true)} />
              <span className="text-xs leading-5 font-normal text-foreground/85">{PERMISSION}</span>
            </Label>
            <Button disabled={busy || !allowedFile || !file} onClick={uploadFile}>
              Upload and find moments
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle>Job</CardTitle>
          <CardDescription>One source video is processed at a time. With a style, clip length, captions and branding come from it; otherwise from Settings.</CardDescription>
        </CardHeader>
        <CardContent>
          {!job && <p className="text-sm text-muted-foreground">No job yet.</p>}
          {job && (
            <div className="space-y-2.5">
              {title && title !== "Untitled" ? <p className="truncate text-sm font-medium">{title}</p> : null}
              {ACTIVE.has(job.status) ? (
                <p className="text-xs text-muted-foreground">
                  This runs on the server. You can refresh, close the tab or sign out, and it keeps going.
                </p>
              ) : null}
              <div className="flex justify-between font-mono text-xs">
                <span>{job.message || job.status}</span>
                <span className="tabular-nums text-muted-foreground">{job.progress}%</span>
              </div>
              <div className="h-2.5 overflow-hidden border border-border bg-muted">
                <div
                  className={`h-full bg-primary transition-all duration-500 ease-out ${job.status === "running" || job.status === "pending" ? "stripes animate-stripes" : ""}`}
                  style={{ width: `${job.progress}%` }}
                />
              </div>
              {job.error && <p className="border border-destructive bg-destructive/10 px-3 py-2 font-mono text-xs text-destructive">{job.error}</p>}
              {clips > 0 && (
                <p className="font-mono text-xs text-foreground">
                  {clips} clips are in the{" "}
                  <Link href="/library" className="underline underline-offset-2">
                    library
                  </Link>
                  , including ones still rendering.
                </p>
              )}
              <p className="font-mono text-[11px] text-muted-foreground">
                Rankings explain the cut. They do not predict views.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={activeItem !== null} onOpenChange={(open) => !open && setActiveItem(null)}>
        <DialogContent className="flex max-h-[88vh] max-w-lg flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b border-border px-6 py-4">
            <DialogTitle className="line-clamp-2 pr-6">{activeItem?.title || "Video details"}</DialogTitle>
            <DialogDescription>
              Upload immediately or schedule / reschedule when this video publishes to YouTube and/or Instagram.
            </DialogDescription>
          </DialogHeader>
          {activeItem ? (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
              <div className="flex gap-3">
                {activeItem.coverPath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`${localFolderBase()}/api/videos/local-folder/cover?path=${encodeURIComponent(activeItem.coverPath)}`}
                    alt={activeItem.title}
                    className="h-32 w-20 shrink-0 border border-border object-cover"
                  />
                ) : null}
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="space-y-1">
                    <Label htmlFor="grid-item-title">Title</Label>
                    <Input
                      id="grid-item-title"
                      value={activeItem.title}
                      onChange={(e) => setActiveItem({ ...activeItem, title: e.target.value })}
                    />
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground break-all">
                    {folderLabel(activeItem.rootFolder)}/{activeItem.fileName}
                    <span className="ml-1.5 whitespace-nowrap">· {formatMb(activeItem.sizeBytes)}</span>
                  </p>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="grid-item-desc">Caption / Description</Label>
                <Textarea
                  id="grid-item-desc"
                  rows={5}
                  className="max-h-44 min-h-24 resize-y overflow-y-auto"
                  value={activeItem.description}
                  onChange={(e) => setActiveItem({ ...activeItem, description: e.target.value })}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Platforms</Label>
                  <div className="flex items-center gap-4 border border-border px-3 py-2 text-xs">
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <Checkbox checked={activeTargetYt} onCheckedChange={(c) => setActiveTargetYt(c === true)} />
                      YouTube
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <Checkbox checked={activeTargetIg} onCheckedChange={(c) => setActiveTargetIg(c === true)} />
                      Instagram
                    </label>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>YouTube Privacy</Label>
                  <Select value={activePrivacy} onValueChange={(v) => setActivePrivacy((v as "public" | "private" | "unlisted") || "public")}>
                    <SelectTrigger className="w-full">
                      <SelectValue>
                        {activePrivacy === "public" ? "Public" : activePrivacy === "unlisted" ? "Unlisted" : "Private"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="public">Public</SelectItem>
                      <SelectItem value="unlisted">Unlisted</SelectItem>
                      <SelectItem value="private">Private</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Schedule / Reschedule (optional)</Label>
                <DateTimePicker
                  value={activeScheduleAt}
                  onChange={setActiveScheduleAt}
                  placeholder="Pick publish date & time"
                />
              </div>
            </div>
          ) : null}
          <DialogFooter className="mx-0 mb-0 shrink-0 flex-wrap gap-2 border-t border-border bg-muted/40 px-6 py-3">
            <Button variant="outline" disabled={activeBusy} onClick={() => setActiveItem(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={activeBusy || !activeScheduleAt}
              onClick={() => void publishActiveItem("schedule")}
            >
              {activeBusy ? <Loader2 className="size-4 animate-spin" /> : null}
              Schedule
            </Button>
            <Button disabled={activeBusy} onClick={() => void publishActiveItem("now")}>
              {activeBusy ? <Loader2 className="size-4 animate-spin" /> : null}
              Upload now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
