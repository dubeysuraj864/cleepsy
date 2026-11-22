import type { TranscriptWindow } from "./types"

export function buildHighlightPrompt(
  window: TranscriptWindow,
  minDur: number,
  maxDur: number,
  focus: string,
): string {
  const lines = window.segments
    .map((segment) => `${segment.start.toFixed(2)}-${segment.end.toFixed(2)} ${segment.text.trim()}`)
    .join("\n")
  return [
    "You choose YouTube Shorts moments from a gameplay, commentary, reaction, or livestream transcript.",
    `Focus: ${focus}.`,
    "Return only JSON with this shape:",
    '{"clips":[{"start":0,"end":20,"title":"specific title","description":"one or two sentences","hashtags":["#Shorts","#Gameplay","#Highlights"],"hookStrength":0.5,"payoffStrength":0.5,"reason":"why this stretch works"}]}',
    `The window covers ${window.start.toFixed(1)}s to ${window.end.toFixed(1)}s of the full video.`,
    "start and end are absolute seconds on the full video, not relative to the window.",
    `Each clip must be between ${minDur} and ${maxDur} seconds.`,
    "Prefer the segment boundaries you are given so a sentence is not cut in half.",
    "Pick at most 3 clips from this window, and only when something is actually worth reviewing.",
    "Titles must describe what happens. Do not promise views, virality, or ranking.",
    "hookStrength and payoffStrength are numbers from 0 to 1.",
    "Transcript:",
    lines || "(no speech in this window)",
  ].join("\n")
}
