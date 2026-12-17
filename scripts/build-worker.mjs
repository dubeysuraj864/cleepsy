import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { build } from "esbuild"

const root = process.cwd()
const outDir = path.join(root, "assets", "worker")
const outFile = path.join(outDir, "worker.cjs")

mkdirSync(outDir, { recursive: true })

await build({
  entryPoints: [path.join(root, "src", "worker.ts")],
  outfile: outFile,
  bundle: true,
  minify: true,
  platform: "node",
  target: "node24",
  format: "cjs",
  external: ["@prisma/client", "googleapis", "node:*", "next/server", "@vercel/sandbox"],
  logLevel: "info",
})

const hash = createHash("sha256")
hash.update(readFileSync(outFile))
hash.update(readFileSync(path.join(root, "prisma", "schema.prisma")))
const font = path.join(root, "assets", "fonts", "Montserrat-ExtraBold.ttf")
if (existsSync(font)) hash.update(readFileSync(font))

const digest = hash.digest("hex").slice(0, 16)
writeFileSync(path.join(outDir, "worker.sha256"), `${digest}\n`, "utf8")
console.log(`Built worker bundle (${digest}) -> ${path.relative(root, outFile)}`)
