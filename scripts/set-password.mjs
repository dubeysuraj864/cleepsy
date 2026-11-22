#!/usr/bin/env node
// Sets the Shortbay login password.
// Prompts on the terminal with hidden input, then writes APP_PASSWORD_HASH (scrypt)
// and a fresh random SESSION_SECRET into .env.local. The password is never printed
// or stored in plain text. A new SESSION_SECRET signs everyone out.

import { randomBytes, scryptSync } from "node:crypto"
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const MIN_LENGTH = 10

// Must match src/lib/auth/password.ts. No "$" because Next's env loader expands it.
export function hashPassword(password, N = 16384, r = 8, p = 1) {
  const salt = randomBytes(16)
  const hash = scryptSync(password.normalize("NFKC"), salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 })
  return ["scrypt", N, r, p, salt.toString("base64url"), hash.toString("base64url")].join(":")
}

export function upsertEnv(text, key, value) {
  const line = `${key}="${value}"`
  const pattern = new RegExp(`^\\s*${key}=.*$`, "m")
  if (pattern.test(text)) return text.replace(pattern, line)
  const sep = text === "" || text.endsWith("\n") ? "" : "\n"
  return `${text}${sep}${line}\n`
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin
    if (!stdin.isTTY) {
      reject(new Error("Run this in a Terminal window so the password can be typed without echo."))
      return
    }
    process.stdout.write(question)
    let value = ""
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding("utf8")
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off("data", onData)
          process.stdout.write("\n")
          resolve(value)
          return
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false)
          process.stdout.write("\n")
          process.exit(130)
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1)
          continue
        }
        if (ch >= " ") value += ch
      }
    }
    stdin.on("data", onData)
  })
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const envPath = path.join(root, ".env.local")
  const first = await promptHidden(`New Shortbay password (min ${MIN_LENGTH} characters): `)
  if (first.length < MIN_LENGTH) {
    console.error(`Too short. Use at least ${MIN_LENGTH} characters; a long passphrase is best.`)
    process.exit(1)
  }
  const second = await promptHidden("Type it again: ")
  if (first !== second) {
    console.error("The two entries did not match. Nothing was changed.")
    process.exit(1)
  }
  let text = existsSync(envPath) ? readFileSync(envPath, "utf8") : ""
  text = upsertEnv(text, "APP_PASSWORD_HASH", hashPassword(first))
  text = upsertEnv(text, "SESSION_SECRET", randomBytes(32).toString("base64url"))
  writeFileSync(envPath, text, { mode: 0o600 })
  chmodSync(envPath, 0o600)
  console.log(`Saved a password hash and a new session secret to ${envPath}.`)
  console.log("Restart Shortbay (stop npm run dev and start it again) so the password takes effect.")
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
