export type CropMode = "center" | "blur" | "smart"
export type EncoderName = "libx264" | "h264_videotoolbox"
export type EncoderPreference = "auto" | EncoderName

export type CropWindow = { x: number; y: number; w: number; h: number }

export type RenderRequest = {
  input: string
  output: string
  start: number
  end: number
  mode: CropMode
  encoder: EncoderName
  crf: number
  preset: string
  subtitlesPath?: string
  smartCrop?: CropWindow | null
  hasAudio?: boolean
}

const PRESETS = new Set(["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow"])

export function resolveEncoder(preference: EncoderPreference, platform = process.platform): EncoderName {
  if (preference === "libx264" || preference === "h264_videotoolbox") return preference
  return platform === "darwin" ? "h264_videotoolbox" : "libx264"
}

export function videotoolboxBitrate(crf: number): string {
  const clamped = Math.min(32, Math.max(16, crf))
  const mbps = Math.round(14 - (clamped - 18) * 0.55)
  return `${Math.min(16, Math.max(4, mbps))}M`
}

export function evenDim(n: number): number {
  const floored = Math.floor(Math.max(0, n))
  return Math.max(2, floored - (floored % 2))
}

export function evenPos(n: number): number {
  const floored = Math.floor(Math.max(0, n))
  return floored - (floored % 2)
}

export function computeCoverCrop(
  srcW: number,
  srcH: number,
  focus: CropWindow | null | undefined,
): CropWindow {
  const aspect = 9 / 16
  let cropW: number
  let cropH: number
  if (srcW / Math.max(1, srcH) > aspect) {
    cropH = evenDim(srcH)
    cropW = evenDim(cropH * aspect)
  } else {
    cropW = evenDim(srcW)
    cropH = evenDim(cropW / aspect)
  }
  cropW = Math.min(cropW, evenDim(srcW))
  cropH = Math.min(cropH, evenDim(srcH))
  let cx = srcW / 2
  let cy = srcH / 2
  if (focus && focus.w > 0 && focus.h > 0) {
    const coverage = (focus.w * focus.h) / (srcW * srcH)
    if (coverage < 0.92) {
      cx = focus.x + focus.w / 2
      cy = focus.y + focus.h / 2
    }
  }
  let x = evenPos(cx - cropW / 2)
  let y = evenPos(cy - cropH / 2)
  if (x + cropW > srcW) x = evenPos(srcW - cropW)
  if (y + cropH > srcH) y = evenPos(srcH - cropH)
  return { x, y, w: cropW, h: cropH }
}

function secs(value: number): string {
  return Math.max(0, value).toFixed(3)
}

function assFilter(filePath: string): string {
  const escaped = filePath.replace(/\\/g, "/").replace(/'/g, "'\\''")
  return `ass='${escaped}'`
}

export function buildVideoFilter(request: Pick<RenderRequest, "mode" | "subtitlesPath" | "smartCrop">): string {
  const caption = request.subtitlesPath ? `,${assFilter(request.subtitlesPath)}` : ""
  if (request.mode === "blur") {
    return [
      "[0:v]split[bg][fg]",
      "[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2[bgb]",
      "[fg]scale=1080:1920:force_original_aspect_ratio=decrease[fgf]",
      `[bgb][fgf]overlay=(W-w)/2:(H-h)/2${caption},format=yuv420p[v]`,
    ].join(";")
  }
  if (request.mode === "smart" && request.smartCrop) {
    const crop = request.smartCrop
    return `[0:v]crop=${crop.w}:${crop.h}:${crop.x}:${crop.y},scale=1080:1920:flags=lanczos${caption},format=yuv420p[v]`
  }
  return `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920${caption},format=yuv420p[v]`
}

export function buildRenderArgs(request: RenderRequest): string[] {
  const duration = Math.max(0.2, request.end - request.start)
  const preroll = request.start > 1 ? 1 : 0
  const inputSeek = Math.max(0, request.start - preroll)
  const trim = request.start - inputSeek
  const crf = Math.min(51, Math.max(0, Math.round(request.crf)))
  const preset = PRESETS.has(request.preset) ? request.preset : "veryfast"
  const args = [
    "-y",
    "-ss",
    secs(inputSeek),
    "-i",
    request.input,
    "-ss",
    secs(trim),
    "-t",
    secs(duration),
    "-filter_complex",
    buildVideoFilter(request),
    "-map",
    "[v]",
  ]
  if (request.hasAudio === false) {
    args.push("-an")
  } else {
    args.push("-map", "0:a:0", "-c:a", "aac", "-b:a", "160k", "-ar", "48000")
  }
  if (request.encoder === "h264_videotoolbox") {
    args.push(
      "-c:v",
      "h264_videotoolbox",
      "-b:v",
      videotoolboxBitrate(crf),
      "-allow_sw",
      "1",
      "-pix_fmt",
      "yuv420p",
    )
  } else {
    args.push("-c:v", "libx264", "-crf", String(crf), "-preset", preset, "-pix_fmt", "yuv420p")
  }
  args.push("-movflags", "+faststart", "-avoid_negative_ts", "make_zero", request.output)
  return args
}

export function buildAudioExtractArgs(input: string, outputWav: string): string[] {
  return ["-y", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", outputWav]
}

export function buildProbeArgs(input: string): string[] {
  return ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", input]
}
