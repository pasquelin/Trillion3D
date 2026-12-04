#!/usr/bin/env node
// Non-code package resources: `tsc` does not know them and does not copy them,
// yet a host serving the built `dist/` as-is requests them by URL alongside the module loading
// them. Without this step, `kernels.wasm` is missing from `dist/` and the math batch kernels
// silently fall back to their JavaScript twins. The committed file is authoritative: this step
// compiles nothing, it copies (`pnpm run build:wasm` is what rebuilds it). Beside the files a world
// needs, it writes their copies as code (`code-copies.ts`).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { BUILT_RESOURCES } from './built-resources.ts'
import { CODE_COPIES, codeCopy } from './code-copies.ts'

const RESSOURCES: [string, string][] = [
  ['sdk-browser/src/wasm', 'kernels.wasm'],
  // The blue noise masks the passes' random numbers are read from (`scripts/dev/blue-noise.ts` makes them).
  ['sdk-browser/src/gpu/noise', 'blueNoise.bin'],
  // The preintegrated skin table the skin shading model reads.
  ['sdk-browser/src/lighting/direct', 'skinTable.bin'],
  // The cloud material's layout pattern and noise volume, its own texture data.
  ['sdk-browser/src/modules/sky/clouds', 'cloudPattern.bin'],
  ['sdk-browser/src/modules/sky/clouds', 'cloudNoise.bin'],
  ['sdk-browser/src/physics', 'joltPhysics.wasm'],
  ['sdk-browser/src/physics', 'joltPhysicsThreads.wasm'],
  ['sdk', 'package.json'],
  // The message catalogue, read at run time by the Node adapter (the compiler embeds it).
  ['sdk-node/src/messages', 'messages.json'],
]

const built: [string, string][] = BUILT_RESOURCES.filter((path) =>
  existsSync(join(REPOSITORY_ROOT, 'packages', path)),
).map((path) => [dirname(path), basename(path)])

let copies = 0
for (const [paquet, nom] of [...RESSOURCES, ...built]) {
  const source = join(REPOSITORY_ROOT, 'packages', paquet, nom)
  if (!existsSync(source)) throw new Error(`ressource absente : packages/${paquet}/${nom}`)
  const dossier = join(REPOSITORY_ROOT, 'dist', paquet)
  mkdirSync(dossier, { recursive: true })
  copyFileSync(source, join(dossier, nom))
  copies++
}
for (const path of CODE_COPIES) {
  const bytes = readFileSync(join(REPOSITORY_ROOT, 'packages', path))
  writeFileSync(join(REPOSITORY_ROOT, 'dist', `${path}.js`), codeCopy(bytes))
}
process.stderr.write(
  `copied ${copies} package resources, wrote ${CODE_COPIES.length} copies as code\n`,
)
