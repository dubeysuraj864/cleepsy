"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"

import { api, formatClock } from "@/components/format"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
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
  outputPath: string
  error: string
  sourceTitle: string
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

export function LibraryPage() {
  const [clips, setClips] = useState<Clip[]>([])
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)

  async function load() {
    try {
      const body = await api<{ clips: Clip[] }>("/api/clips")
      setClips(body.clips)
      setError("")
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load clips")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const kick = setTimeout(() => void load(), 0)
    const timer = setInterval(() => void load(), 4000)
    return () => {
      clearTimeout(kick)
      clearInterval(timer)
    }
  }, [])

  async function save(clip: Clip) {
    try {
      await api(`/api/clips/${clip.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: clip.title,
          description: clip.description,
          hashtags: clip.hashtags,
          startSec: clip.startSec,
          endSec: clip.endSec,
        }),
      })
      toast.success("Clip saved")
      await load()
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Save failed")
    }
  }

  function update(id: string, patch: Partial<Clip>) {
    setClips((current) => current.map((clip) => (clip.id === id ? { ...clip, ...patch } : clip)))
  }

  if (loading) return <p className="text-muted-foreground">Loading the library…</p>
  if (error) return <p className="text-destructive">{error}</p>

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-4xl" style={{ fontFamily: "var(--font-display)" }}>Clip library</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Review the cut, the wording, and the score breakdown. Nothing here is a guarantee that a Short will travel. Approve a clip when you would actually post it.
        </p>
      </header>
      {clips.length === 0 && (
        <Card>
          <CardContent className="text-muted-foreground">
            No clips yet. Generate some from a video you have permission to reuse.
          </CardContent>
        </Card>
      )}
      <div className="grid gap-4">
        {clips.map((clip) => (
          <Card key={clip.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{clip.sourceTitle}</CardTitle>
                <div className="flex gap-2">
                  <Badge variant="outline">{clip.status}</Badge>
                  <Badge variant="secondary">{clip.engine}</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 lg:grid-cols-[280px_1fr]">
              <div>
                {clip.outputPath ? (
                  <video className="aspect-[9/16] w-full rounded-lg bg-black" controls playsInline src={`/api/media/clips/${clip.id}`} />
                ) : (
                  <div className="flex aspect-[9/16] items-center justify-center rounded-lg bg-muted text-center text-sm text-muted-foreground">
                    {clip.status === "failed" ? clip.error || "Render failed" : "Render in progress or not started"}
                  </div>
                )}
              </div>
              <div className="space-y-3">
                <Input value={clip.title} onChange={(event) => update(clip.id, { title: event.target.value })} />
                <Textarea value={clip.description} onChange={(event) => update(clip.id, { description: event.target.value })} />
                <Input
                  value={clip.hashtags.join(" ")}
                  onChange={(event) => update(clip.id, { hashtags: event.target.value.split(/\s+/).filter(Boolean) })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <LabelledNumber label="Start (sec)" value={clip.startSec} onChange={(startSec) => update(clip.id, { startSec })} />
                  <LabelledNumber label="End (sec)" value={clip.endSec} onChange={(endSec) => update(clip.id, { endSec })} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatClock(clip.startSec)}–{formatClock(clip.endSec)} · model confidence {Math.round(clip.confidence * 100)} · {clip.reason}
                </p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
                  {SCORE_LABELS.map((item) => (
                    <div key={item.key}>
                      <div className="flex justify-between text-[11px] text-muted-foreground">
                        <span>{item.label}</span>
                        <span>{clip.scores[item.key] ?? "–"}</span>
                      </div>
                      <div className="h-1 overflow-hidden rounded bg-muted">
                        <div className="h-full bg-primary" style={{ width: `${Number(clip.scores[item.key] ?? 0)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                {!clip.scores.energyMeasured && <p className="text-[11px] text-muted-foreground">Energy was not measured, so that bar stays neutral at 50.</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => save(clip)}>Save</Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await save(clip)
                      await api(`/api/clips/${clip.id}/render`, { method: "POST" })
                      toast.success("Render queued")
                    }}
                  >
                    Regenerate
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!clip.outputPath}
                    onClick={async () => {
                      await api(`/api/clips/${clip.id}/approve`, { method: "POST" })
                      toast.success("Approved")
                      await load()
                    }}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={async () => {
                      await api(`/api/clips/${clip.id}`, { method: "DELETE" })
                      toast.success("Deleted locally")
                      await load()
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}

function LabelledNumber({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="space-y-1 text-xs text-muted-foreground">
      {label}
      <Input type="number" step="0.1" value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  )
}
