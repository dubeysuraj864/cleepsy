import type { Segment, WordTiming } from "../highlights/types"

export type CaptionWord = WordTiming

export function assTime(seconds: number): string {
  const centiseconds = Math.max(0, Math.round(seconds * 100))
  const cs = centiseconds % 100
  const totalSeconds = Math.floor(centiseconds / 100)
  const s = totalSeconds % 60
  const m = Math.floor(totalSeconds / 60) % 60
  const h = Math.floor(totalSeconds / 3600)
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`
}

export function escapeAss(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}").replace(/\r?\n/g, " ")
}

export function wordsForClip(segments: Segment[], clipStart: number, clipEnd: number): CaptionWord[] {
  const words: CaptionWord[] = []
  for (const segment of segments) {
    if (segment.end <= clipStart || segment.start >= clipEnd) continue
    if (segment.words && segment.words.length > 0) {
      for (const word of segment.words) {
        if (word.end <= clipStart || word.start >= clipEnd) continue
        const text = word.text.trim()
        if (!text) continue
        words.push({
          start: Math.max(0, word.start - clipStart),
          end: Math.max(0.05, Math.min(clipEnd, word.end) - clipStart),
          text,
        })
      }
      continue
    }
    const tokens = segment.text.trim().split(/\s+/).filter(Boolean)
    if (tokens.length === 0) continue
    const visibleStart = Math.max(segment.start, clipStart)
    const visibleEnd = Math.min(segment.end, clipEnd)
    const span = Math.max(0.2, visibleEnd - visibleStart)
    tokens.forEach((token, index) => {
      const start = visibleStart - clipStart + (span * index) / tokens.length
      const end = visibleStart - clipStart + (span * (index + 1)) / tokens.length
      words.push({ start: Math.max(0, start), end: Math.max(start + 0.05, end), text: token })
    })
  }
  return words
}

export function chunkCaptionWords(words: CaptionWord[], minWords = 2, maxWords = 4): CaptionWord[][] {
  const groups: CaptionWord[][] = []
  let current: CaptionWord[] = []
  const flush = () => {
    if (current.length > 0) groups.push(current)
    current = []
  }
  for (const word of words) {
    current.push(word)
    const punctuated = /[.!?]$/.test(word.text)
    if (current.length >= maxWords || (punctuated && current.length >= minWords)) flush()
  }
  flush()
  return groups
}

export function buildAss(segments: Segment[], clipStart: number, clipEnd: number): string {
  const groups = chunkCaptionWords(wordsForClip(segments, clipStart, clipEnd))
  const events = groups
    .map((group) => {
      const start = group[0].start
      const end = Math.max(start + 0.12, group[group.length - 1].end)
      const text = escapeAss(
        group
          .map((word) => word.text.replace(/^[,.!?]+|[,]+$/g, ""))
          .join(" ")
          .toUpperCase(),
      )
      return `Dialogue: 0,${assTime(start)},${assTime(end)},Default,,0,0,0,,${text}`
    })
    .join("\n")
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,68,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,5,0,2,72,72,280,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events}
`
}
