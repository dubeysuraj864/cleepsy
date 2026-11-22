"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { api, formatBytes, formatClock } from "@/components/format"

type Overview = {
  counts: { sources: number; clips: number; pendingApprovals: number; scheduled: number; published: number }
  disk: { freeBytes: number; warn: boolean; blocked: boolean; path: string }
  activeJobs: { id: string; type: string; status: string; progress: number; message: string }[]
  recentClips: { id: string; title: string; status: string; startSec: number; endSec: number; confidence: number; sourceTitle: string }[]
  youtube: { connected: boolean; channelTitle: string }
  tools: { ffmpeg: string | null; ytdlp: string | null; ollama: string | null; whisperBinary: string | null; whisperModel: string | null }
}

const stats = [
  ["sources", "Source videos"],
  ["clips", "Clips"],
  ["pendingApprovals", "Waiting for review"],
  ["scheduled", "Scheduled"],
  ["published", "Published"],
] as const

export function OverviewPage() {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    let stop = false
    const load = () => {
      api<Overview>("/api/overview")
        .then((next) => {
          if (!stop) {
            setData(next)
            setError("")
          }
        })
        .catch((reason: Error) => {
          if (!stop) setError(reason.message)
        })
    }
    load()
    const timer = setInterval(load, 2000)
    return () => {
      stop = true
      clearInterval(timer)
    }
  }, [])

  if (error && !data) {
    return <p className="text-destructive">Could not load the studio. {error}</p>
  }
  if (!data) return <p className="text-muted-foreground">Loading the studio…</p>

  const missing = [
    !data.tools.ffmpeg ? "FFmpeg" : null,
    !data.tools.ytdlp ? "yt-dlp" : null,
    !data.tools.whisperBinary ? "whisper.cpp" : null,
    !data.tools.whisperModel ? "a Whisper model" : null,
    !data.tools.ollama ? "Ollama" : null,
  ].filter(Boolean)

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">Tonight&apos;s bay</p>
        <h1 className="text-4xl" style={{ fontFamily: "var(--font-display)" }}>
          Gameplay in. Shorts out.
        </h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Shortbay cuts long GTA sessions, commentary, and livestreams into vertical clips on this machine. Scores are an explanation, not a promise of views.
        </p>
      </header>
      {data.disk.warn && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          {formatBytes(data.disk.freeBytes)} on {data.disk.path}. Free space before the next long VOD, or point storage at an external drive in Settings.
        </div>
      )}
      {missing.length > 0 && (
        <div className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
          Still missing locally: {missing.join(", ")}.
          {missing.includes("Ollama") ? " Ranking will use speech density until Ollama is running, and those clips are labeled heuristic." : ""}
        </div>
      )}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {stats.map(([key, label]) => (
          <Card key={key}>
            <CardHeader>
              <CardTitle className="text-muted-foreground">{label}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl tabular-nums" style={{ fontFamily: "var(--font-display)" }}>
                {data.counts[key]}
              </p>
            </CardContent>
          </Card>
        ))}
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Active work</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.activeJobs.length === 0 && <p className="text-muted-foreground">Nothing is processing. One video at a time is the default.</p>}
            {data.activeJobs.map((job) => (
              <div key={job.id}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{job.message || job.type}</span>
                  <span className="tabular-nums text-muted-foreground">{job.progress}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-primary" style={{ width: `${job.progress}%` }} />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent clips</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.recentClips.length === 0 && (
              <p className="text-muted-foreground">
                No clips yet. <Link className="underline" href="/create">Bring in a video you have rights to.</Link>
              </p>
            )}
            {data.recentClips.map((clip) => (
              <div key={clip.id} className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{clip.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {clip.sourceTitle} · {formatClock(clip.startSec)}–{formatClock(clip.endSec)} · confidence {Math.round(clip.confidence * 100)}
                  </p>
                </div>
                <Badge variant="outline">{clip.status}</Badge>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              YouTube: {data.youtube.connected ? data.youtube.channelTitle || "connected" : "not connected"}
            </p>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
