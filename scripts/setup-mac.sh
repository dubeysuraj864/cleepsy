#!/usr/bin/env bash
# Idempotent setup for Shortbay on an Apple Silicon Mac.
# It uses Homebrew only. It does not call sudo and it does not change system Python.

set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

say() { printf "\n== %s\n" "$1"; }

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This script is for macOS. On this machine, install node, ffmpeg, and yt-dlp with your package manager,"
  echo "then build whisper.cpp without Metal. The app itself still runs anywhere Node 20+ and FFmpeg exist."
  exit 1
fi

arch="$(uname -m)"
if [ "$arch" != "arm64" ]; then
  echo "This Mac is ${arch}. The script targets Apple Silicon. Homebrew packages still work, but Metal is not assumed."
fi

say "Checking free disk space"
avail_kb="$(df -Pk "$HOME" | awk 'NR==2 {print $4}')"
avail_gb="$((avail_kb / 1024 / 1024))"
echo "About ${avail_gb} GB free under ${HOME}."
if [ "$avail_gb" -lt 8 ]; then
  echo "Stop: under 8 GB free. Whisper, an Ollama model, and one gameplay file will not fit safely."
  exit 1
fi
if [ "$avail_gb" -lt 20 ]; then
  echo "Warning: under 20 GB free. A 256 GB Mac fills up fast once VODs land. Set an external storage directory in Settings."
fi

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew is not installed. Install it from https://brew.sh and run this script again."
  echo "Shortbay will not install Homebrew for you, because that installer asks for your password."
  exit 1
fi

say "Homebrew packages: node, ffmpeg, yt-dlp, ollama, cmake"
echo "node runs the app. ffmpeg cuts and encodes. yt-dlp downloads videos you own. ollama runs the local model. cmake builds whisper.cpp."
brew install node ffmpeg-full yt-dlp ollama cmake

say "whisper.cpp with Metal"
whisper_dir="$root/vendor/whisper.cpp"
mkdir -p "$root/vendor"
if [ ! -d "$whisper_dir/.git" ]; then
  git clone --depth 1 https://github.com/ggml-org/whisper.cpp.git "$whisper_dir"
else
  git -C "$whisper_dir" pull --ff-only || true
fi
cmake -S "$whisper_dir" -B "$whisper_dir/build" -DGGML_METAL=ON
cmake --build "$whisper_dir/build" -j"$(sysctl -n hw.ncpu)"
if [ ! -x "$whisper_dir/build/bin/whisper-cli" ] && [ ! -x "$whisper_dir/build/bin/main" ]; then
  echo "The whisper.cpp build finished without whisper-cli or main. Check the cmake log above."
  exit 1
fi
echo "Metal is enabled for this build. Confirm later with: scripts/doctor"

say "Whisper base.en model"
model="$whisper_dir/models/ggml-base.en.bin"
if [ ! -f "$model" ]; then
  (cd "$whisper_dir" && bash ./models/download-ggml-model.sh base.en)
else
  echo "Model already present: $model"
fi

say "Ollama model"
echo "Starting ollama if it is not already serving on localhost."
if ! curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  brew services start ollama || true
  if ! curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
    nohup ollama serve >/tmp/shortbay-ollama.log 2>&1 &
    sleep 2
  fi
fi
if curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  ollama pull llama3.2:3b
else
  echo "Ollama did not come up. Later, run: ollama serve && ollama pull llama3.2:3b"
fi

say "App dependencies and database"
if [ ! -f "$root/.env.local" ]; then
  cp "$root/.env.example" "$root/.env.local"
  SHORTBAY_KEY="$(openssl rand -base64 32)"
  export SHORTBAY_KEY
  python3 - <<'PY'
import os
from pathlib import Path
path = Path(".env.local")
text = path.read_text()
key = os.environ["SHORTBAY_KEY"]
needle = 'TOKEN_ENCRYPTION_KEY="replace-with-at-least-16-characters"'
path.write_text(text.replace(needle, f'TOKEN_ENCRYPTION_KEY="{key}"', 1))
PY
  unset SHORTBAY_KEY
  echo "Wrote .env.local with a new TOKEN_ENCRYPTION_KEY. The key was not printed."
else
  echo ".env.local already exists. Left it alone."
fi
npm install
# The Prisma CLI only reads .env, but Shortbay keeps settings in .env.local.
# Export DATABASE_URL from .env.local so migrate finds the database.
if [ -z "${DATABASE_URL:-}" ]; then
  DATABASE_URL="$(grep -E '^[[:space:]]*DATABASE_URL=' "$root/.env.local" | tail -n 1 | cut -d= -f2- | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
fi
export DATABASE_URL="${DATABASE_URL:-file:../data/shortbay.db}"
npx prisma migrate deploy
mkdir -p "$root/data/library"

say "Done"
echo "Next:"
echo "  bash scripts/doctor"
echo "  npm run dev"
echo "Open http://127.0.0.1:43123"
echo "Add your Google client id and secret in Settings before connecting YouTube."
echo "See docs/google-oauth.md."
