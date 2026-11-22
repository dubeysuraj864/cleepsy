# Shortbay

Shortbay is a local studio for turning long gameplay, commentary, reactions, and livestreams into YouTube Shorts. It is meant to run on Suraj's MacBook Air (Apple Silicon, 16 GB) with no paid APIs and no hosting. Transcription is whisper.cpp, ranking is a local Ollama model, cuts are FFmpeg, and the database is SQLite.

The app listens on `127.0.0.1` only. YouTube tokens are encrypted with a key that stays in `.env.local`. Downloads require a checkbox that you own the video or have permission to reuse it. Shortbay does not try to bypass DRM or access controls.

Scores explain why a moment was kept. They are not a prediction of views.

## What you need

- macOS on Apple Silicon
- [Homebrew](https://brew.sh)
- About 20 GB free if you also pull a small Ollama model and keep a couple of VODs. The setup script stops below 8 GB and warns below 20 GB.

## From clone to the first clip

```bash
git clone <your-repo-url> shortbay
cd shortbay
bash scripts/setup-mac.sh
bash scripts/doctor
npm run dev
```

Open [http://127.0.0.1:43123](http://127.0.0.1:43123).

`scripts/setup-mac.sh` is safe to run again. It explains each install, uses Homebrew only, and does not call sudo. It will:

1. Install `node`, `ffmpeg`, `yt-dlp`, `ollama`, and `cmake`.
2. Clone and build whisper.cpp with Metal (`-DGGML_METAL=ON`).
3. Download `ggml-base.en.bin`.
4. Pull `llama3.2:3b` when the local Ollama server is up.
5. Create `.env.local` with a random `TOKEN_ENCRYPTION_KEY` if you do not already have one.
6. Install npm packages and apply the Prisma migrations.

Then:

1. On **Create**, either paste a YouTube URL you have rights to and check the permission box, or choose a local file and check the same box.
2. Wait for the job. One video is processed at a time. Audio is extracted to a 16 kHz mono WAV and deleted after transcription.
3. Open **Library**, edit the title or the in and out points, regenerate if you changed the cut, and approve the clips you want.
4. For YouTube, follow [docs/google-oauth.md](docs/google-oauth.md), then connect on **Publishing**. The default privacy is private, and the first public upload asks you to confirm.

If a YouTube download fails, the job tells you to upload the file. That is the path for private or protected videos.

## Day to day

```bash
npm run dev          # http://127.0.0.1:43123, worker included
npm test             # unit tests plus a real FFmpeg render
npm run db:deploy    # apply migrations
bash scripts/doctor
```

`npm run build && npm start` serves the production build on the same host and port. The queue starts with the server.

## Pages

- **Overview** — source videos, clips, reviews waiting, scheduled uploads, published uploads, disk warning, active jobs.
- **Create** — URL or file, required permission checkbox, live job progress.
- **Library** — preview, score breakdown, editable times and metadata, regenerate, approve, delete.
- **Publishing** — connect or disconnect, quota units, upload now, schedule, history.
- **Settings** — Ollama model from the local daemon, Whisper paths and threads, encoder, CRF, crop, storage directory, cleanup, OAuth client, automation.

## How a clip is chosen

1. FFmpeg writes 16 kHz mono audio without loading the video into Node.
2. whisper.cpp writes timestamped JSON, including word offsets when the model file provides them.
3. Long transcripts are sent to Ollama in overlapping windows. The model must return JSON.
4. Optional loudness (`astats`) and scene-change passes score the candidates. Each component is shown in the library.
5. In and out points snap to transcript segments, inside your min and max duration (20–45 seconds by default, 3–10 clips).
6. FFmpeg renders 1080×1920 H.264/AAC. Blurred-background fit is the default for horizontal gameplay. Captions are burned in as short bold ASS cues. FFmpeg concurrency defaults to 1.

If Ollama is down, the same screen shows a speech-density fallback and labels the clip `heuristic`.

## Jobs

Jobs live in SQLite. The worker inside `npm run dev` claims one at a time, retries with exponential backoff, and on startup requeues anything left `running` after a sleep or a crash. Upload retries search your channel for a `shortbay:<clip id>` marker before calling `videos.insert` again, and the database has a unique key per rendered file so the same file cannot be inserted twice.

Automation defaults: manual review on, privacy private. Unattended public publishing stays off until Settings makes you confirm it. The first public upload still needs a confirmation dialog.

## Layout

```
src/app                  pages and API routes
src/components           dashboard
src/lib/highlights       scoring, snapping, JSON parsing
src/lib/ffmpeg           command builder and render
src/lib/subtitles        ASS captions
src/lib/whisper          whisper.cpp
src/lib/ollama           local model client
src/lib/queue            SQLite job queue
src/lib/youtube          OAuth, quota, upload policy
src/lib/pipeline         import, transcribe, render, upload
prisma                   schema and migrations
scripts/setup-mac.sh     Homebrew setup
scripts/doctor           dependency check
docs                     OAuth and troubleshooting
tests                    vitest
```

More detail: [docs/google-oauth.md](docs/google-oauth.md) and [docs/troubleshooting.md](docs/troubleshooting.md).

## Remote access via Cloudflare Tunnel

Shortbay listens only on `127.0.0.1`. To open it from your phone or another computer for free, run a Cloudflare quick tunnel (no Cloudflare account needed) in front of a password.

One-time setup:

```bash
brew install cloudflared
# in .env.local
ALLOWED_HOSTS="*.trycloudflare.com"
npm run set-password      # hidden prompt; writes APP_PASSWORD_HASH and SESSION_SECRET to .env.local
```

Restart `npm run dev` (or `npm run start`) after setting the password, then:

```bash
npm run tunnel
```

It prints a `https://<random>.trycloudflare.com` address. Keep that Terminal window open; Ctrl+C closes the tunnel.

How it is protected:

- `npm run tunnel` refuses to start unless a password is set and the running app answers a tunnel-style request with 401.
- With `APP_PASSWORD_HASH` set, every page and API route needs a session, except `/login`, the login API, static assets, and the Google OAuth callback (which is protected by its own signed state). Pages redirect to `/login`; APIs return 401.
- The password is stored only as a scrypt hash. The session is an HMAC-signed, HttpOnly, SameSite=Lax cookie (Secure over https) that lasts 7 days. Running `npm run set-password` again rotates `SESSION_SECRET` and signs every device out.
- Login attempts are limited to 5 per minute per IP (in memory, reset on restart).
- Requests on localhost also need the password unless you set `AUTH_LOCAL_BYPASS="true"`. Tunnelled requests never get the bypass.
- Hosts not in `ALLOWED_HOSTS` get 403, and API calls must come from the same origin as the page.

Things to know:

- The quick-tunnel URL changes every time the tunnel starts. For a fixed address, create a named tunnel on a free Cloudflare account and add its hostname to `ALLOWED_HOSTS`.
- Anyone with the URL and the password controls the app, including your connected YouTube channel. Use a long passphrase and stop the tunnel when you don't need it.
- Quick tunnels are meant for testing, have no uptime guarantee, and stop when the Mac sleeps or the window closes.
- Google OAuth: keep `GOOGLE_REDIRECT_URI` on `http://127.0.0.1:43123/api/youtube/callback` and connect YouTube from the Mac itself. Connecting through the tunnel would need the tunnel URL added as an authorized redirect URI in Google Cloud and in `GOOGLE_REDIRECT_URI`, and it changes on every restart, so connecting locally is simpler. Uploads still work from the tunnel once connected.
- `npm run dev` over a tunnel works but is slow; `npm run build && npm run start` is faster for remote use.

## Tests

`npm test` covers highlight JSON and scoring, boundary snapping, the FFmpeg command builder, ASS generation, queue retry and recovery, duplicate-upload prevention, scheduling, and an end-to-end render of a generated test video through real FFmpeg. YouTube itself is mocked. whisper.cpp and Ollama are used when they are installed; otherwise the pipeline test feeds a transcript and a fake model through the same interfaces.
