"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"

import { api } from "@/components/format"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const PERMISSION = "I own this video or have permission to reuse it. Shortbay will not try to bypass DRM or access controls."

type Job = { id: string; status: string; progress: number; message: string; error: string; type: string }

export function CreatePage() {
  const [url, setUrl] = useState("")
  const [allowedUrl, setAllowedUrl] = useState(false)
  const [allowedFile, setAllowedFile] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const [videoId, setVideoId] = useState("")
  const [busy, setBusy] = useState(false)
  const [clips, setClips] = useState(0)

  useEffect(() => {
    if (!job || job.status === "succeeded" || job.status === "failed") return
    const timer = setInterval(() => {
      api<{ job: Job }>(`/api/jobs/${job.id}`)
        .then((body) => setJob(body.job))
        .catch((error: Error) => toast.error(error.message))
      if (videoId) {
        api<{ video: { clips: unknown[]; jobs: Job[] } }>(`/api/videos/${videoId}`)
          .then((body) => {
            setClips(body.video.clips.length)
            const active = body.video.jobs.find((item) => item.status === "running" || item.status === "pending")
            if (active && active.id !== job.id) setJob(active)
          })
          .catch(() => undefined)
      }
    }, 1500)
    return () => clearInterval(timer)
  }, [job, videoId])

  async function importUrl() {
    setBusy(true)
    try {
      const body = await api<{ videoId: string; jobId: string }>("/api/videos/import", {
        method: "POST",
        body: JSON.stringify({ url, permissionConfirmed: allowedUrl }),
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
      const response = await fetch("/api/videos/upload", {
        method: "POST",
        headers: {
          "x-permission-confirmed": "yes",
          "x-filename": encodeURIComponent(file.name),
          "content-type": file.type || "application/octet-stream",
        },
        body: file,
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Upload failed")
      setVideoId(data.videoId)
      setJob({ id: data.jobId, status: "pending", progress: 0, message: "Queued", error: "", type: "process_video" })
      toast.success("File stored. Transcription is queued.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-4xl" style={{ fontFamily: "var(--font-display)" }}>Create clips</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Paste a YouTube link you are allowed to reuse, or choose a file already on this Mac. Shortbay will not try to get around a private, age-gated, or protected video.
        </p>
      </header>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>YouTube URL</CardTitle>
            <CardDescription>yt-dlp downloads only after you check the box.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
            <Label className="items-start gap-3">
              <Checkbox checked={allowedUrl} onCheckedChange={(checked) => setAllowedUrl(checked === true)} />
              <span className="text-sm leading-5 font-normal">{PERMISSION}</span>
            </Label>
            <Button disabled={busy || !allowedUrl || !url.trim()} onClick={importUrl}>
              Download and find moments
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Local file</CardTitle>
            <CardDescription>Use this when a download fails or the video never lived on YouTube.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Input type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.mkv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            <Label className="items-start gap-3">
              <Checkbox checked={allowedFile} onCheckedChange={(checked) => setAllowedFile(checked === true)} />
              <span className="text-sm leading-5 font-normal">{PERMISSION}</span>
            </Label>
            <Button disabled={busy || !allowedFile || !file} onClick={uploadFile}>
              Upload and find moments
            </Button>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Job</CardTitle>
          <CardDescription>One source video is processed at a time. Duration, subtitles, and crop mode live in Settings.</CardDescription>
        </CardHeader>
        <CardContent>
          {!job && <p className="text-muted-foreground">No job yet.</p>}
          {job && (
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>{job.message || job.status}</span>
                <span className="tabular-nums">{job.progress}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${job.progress}%` }} />
              </div>
              {job.error && <p className="text-sm text-destructive">{job.error}</p>}
              {clips > 0 && <p className="text-sm">{clips} clips are in the library, including ones still rendering.</p>}
              <p className="text-xs text-muted-foreground">
                Rankings explain the cut. They do not predict views.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
