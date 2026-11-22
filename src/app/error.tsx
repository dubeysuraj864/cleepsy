"use client"

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="space-y-3">
      <h1 className="text-2xl" style={{ fontFamily: "var(--font-display)" }}>The page hit an error</h1>
      <p className="text-sm text-muted-foreground">{error.message}</p>
      <button className="underline" onClick={reset}>Try again</button>
    </div>
  )
}
