#!/usr/bin/env node
// `pnpm run check:bundle-size`: the gzip size of the CDN core against its budget, after `build`.
// The core is what a page downloads before its first frame: `dist/trillion3d.module.js` and every
// chunk it imports statically. A chunk it imports dynamically — an optional family, a renderer —
// is fetched on first use and is not counted; neither are the workers and the WebAssembly modules.
// Every family module (`../build/bundle-fold.ts`) must be such a chunk: one the core holds fails the gate,
// by name; so does a source the core must never hold (`NOT_IN_CORE`), one the renderer — its
// family's chunk and the chunks it imports statically — must never hold (`NOT_IN_RENDERER`), and a
// source moved out of such a feature into what the core holds unless held there as core by nature
// (`feature-moves.ts`): a move satisfies a folder, never the feature. The core is listed by source
// folder. gzip is measured with CI's Node, whose zlib the budget was set with.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { gzipSync } from 'node:zlib'
import { BUNDLE_ENTRY } from '../build/build-bundle.ts'
import { FAMILY_MODULES, familyChunks, type Family } from '../build/bundle-fold.ts'
import { coreSources } from '../build/core-sources.ts'
import { featureMoves, renamesSince } from './feature-moves.ts'
import { NOT_IN_RENDERER } from '../build/not-in-renderer.ts'

/** The budget of the gzip core, in bytes: the 337 473 bytes measured once the LLM kit left for its
 *  own entry (`trillion3d/llm`) and the stats panel, the session runtime, the scene and model loads,
 *  the page tasks and the page install shaders became families, and about 3.5 kB of margin. The
 *  core had grown from 255 319 bytes (the budget of 259 000) to 632 720 while the gate went unrun;
 *  what stays is read synchronously by the public API — the settings' rules a world resolves at
 *  `createWorld`, the pass table of `gpuPassStageOf`, `DIAGNOSTICS`, the light store, the material
 *  graph. A declared value, not a derived one; a pull request that crosses it says why, and raises it.
 *  Raised to 342 000 (3 Nov. 2026) for the world's GPU lifecycle: a lost device given back and asked
 *  again after growing waits, a hidden or left page holding no session (`pageLeave.ts`).
 *  Raised to 346 500 (5 Nov. 2026) for the 2.9 kB of issue 1527: a frame's costs paid in code, each
 *  measured against its bytes, the rows' runs, the marks, a kernel's copies, the metrics by name.
 *  Kept at 346 500 (11 Nov. 2026) when issue 1286's core diet took the core from 344 467 bytes to
 *  326 837: the 19.7 kB of margin is the room of the lots then in review.
 *  Raised to 424 000 (18 Nov. 2026), the gate having gone unrun for a week of merges that took the
 *  core to 459 052: what had no business there is out (the sky its world read through the read
 *  side's door, the frame pace a view's cap rule pulled, the shadow budget's derivation, 38.6 kB),
 *  and what stays at 420 453 is read synchronously — the ragdoll catalogue's tables pages and
 *  players' code read for their interface (about 23 kB), every engine setting a world validates at
 *  `createWorld` (about 20 kB more since the settings were all exposed), the earlier names a saved
 *  scene or an option is still read under (about 10 kB, the accessors set on the prototypes), the
 *  scene's contents the handles read. Lowered to 415 000 the same day, the core at 412 101 once out
 *  of it: the run-time assemblies, a family fetched by the first mesh that may join one (16.5 kB
 *  minified), and the view probes' and the reflections' resolution, which the renderer alone reads
 *  (`viewProbeResolve.ts`, `reflectionResolve.ts`). Raised to 432 000 on the boss's word to turn the CI
 *  green again (#1648), the core at 429 658 on the CI's Node 26 — past 415 000 since the first
 *  release (423 642 at 1.0.0) —; brought back to 415 000 by #1652. Raised to 450 000 on the
 *  boss's word on 2026-12-18 (#1682), the core at 436 571 on the CI's Node 26: the grass varieties'
 *  defaults, its pushers and the ground grid's look, which the public API reads without fetching a
 *  family. Lowered to 415 000 by #1652, the core at
 *  412 978 on the CI's Node 26: the
 *  bundle writes a shared name once (`../build/bundle-names.ts`), the renamed names are packed
 *  (`../build/bundle-tables.ts`), and what a world's scene draws is the session family's code but
 *  for its cuts, asked before that code arrives
 *  (`sdk-browser/src/session/world/contentsHeld.ts`). The levers left: the catalogue's sentences
 *  apart from its rows, and the smaller settings' resolutions still beside their rules (ambient
 *  occlusion, subsurface scattering, the field's sky occlusion, the mesh field trace, the screen
 *  tracing: about 3 kB). A Mac's zlib measures the same core about 2 kB smaller. */
const CORE_BUDGET_BYTES = 415_000

/** `from"./x.js"` and a bare `import"./x.js"`, as esbuild writes them, never `import("./x.js")`. */
const STATIC_IMPORT = /(?:\bfrom\s*|\bimport\s*)(["'])(\.\/[^"']+)\1/g

/** The files of the core: `entry` and the chunks it imports statically, transitively. */
export function coreFiles(dist: string, entry = BUNDLE_ENTRY): string[] {
  const found = [entry]
  for (let at = 0; at < found.length; at++)
    for (const [, , path] of readFileSync(join(dist, found[at]), 'utf8').matchAll(STATIC_IMPORT)) {
      const name = path.slice(2)
      if (!found.includes(name)) found.push(name)
    }
  return found
}

/** The family modules the core holds instead of fetching them on first use: those the build
 *  made no chunk of, and those whose chunk the core imports statically. */
export function familiesInCore(dist: string, files = coreFiles(dist)) {
  return (Object.keys(FAMILY_MODULES) as Family[]).flatMap((family) =>
    familyChunks(dist, family)
      .filter(({ chunk }) => !chunk || files.includes(chunk))
      .map(({ module }) => `${family} (${module})`),
  )
}

/** The files any page that draws downloads: the renderer's chunk (the `webgpu` family's) and the
 *  chunks it imports statically, transitively (`coreFiles`); none where the build made no chunk of it. */
function rendererFiles(dist: string) {
  const [renderer] = familyChunks(dist, 'webgpu')
  return renderer?.chunk ? coreFiles(dist, renderer.chunk) : []
}

/** The core's gzip size, its source folders, and the lines the CI prints. */
export function coreSize(dist: string, budget = CORE_BUDGET_BYTES) {
  const files = coreFiles(dist),
    held = familiesInCore(dist, files),
    sources = coreSources(dist, files),
    drawing = rendererFiles(dist),
    // No renderer chunk, no renderer to read: the gate fails on that by name (`familiesInCore`).
    renderer = drawing.length ? coreSources(dist, drawing, NOT_IN_RENDERER) : null
  const bytes = files.reduce(
    (sum, name) => sum + gzipSync(readFileSync(join(dist, name)), { level: 9 }).length,
    0,
  )
  const within = bytes <= budget,
    forbidden = sources?.forbidden ?? [],
    drawn = renderer?.forbidden ?? []
  const families = held.length
    ? `, and holds ${held.join(', ')}, to be loaded on first use`
    : `; ${Object.keys(FAMILY_MODULES).join(', ')} load on first use`
  const folders = (sources?.folders ?? []).map(
    ([folder, size]) => `  ${(size / 1000).toFixed(1).padStart(7)} kB  ${folder}`,
  )
  return {
    bytes,
    fits: within && !held.length && !forbidden.length && !drawn.length,
    line: `CDN core: ${bytes} bytes gzip in ${files.length} files, ${within ? 'within' : 'OVER'} its budget of ${budget}${families}`,
    folders: sources
      ? [`CDN core by source folder, minified:`, ...folders]
      : ['CDN core by source folder: no sources file, rebuild with `pnpm run build`'],
    forbidden: [
      ...forbidden.map((source) => `CDN core holds ${source}, which it must never hold`),
      ...drawn.map((source) => `CDN renderer holds ${source}, which it must never hold`),
    ],
    stale: [
      ...(sources?.stale ?? []).map(
        (source) => `CDN core no longer holds ${source}: its held entry is stale, remove it`,
      ),
      ...(renderer?.stale ?? []).map(
        (source) => `CDN renderer no longer holds ${source}: its held entry is stale, remove it`,
      ),
    ],
    holds: sources?.holds,
  }
}

/** CI's Node, the one the budget is measured with: the default of the Node action's version
 *  (`.github/actions/node/action.yml`). */
export function ciNode(root = '.') {
  const action = readFileSync(join(root, '.github/actions/node/action.yml'), 'utf8')
  return /node-version:[^]*?default:\s*'([\d.]+)'/.exec(action)?.[1]
}

if (import.meta.main) {
  const ci = ciNode()
  const ciBinary = join(
    process.env.NVM_DIR ?? join(homedir(), '.nvm'),
    `versions/node/v${ci}/bin/node`,
  )
  if (ci && process.versions.node !== ci && existsSync(ciBinary))
    process.exit(spawnSync(ciBinary, process.argv.slice(1), { stdio: 'inherit' }).status ?? 1)
  // A stale held entry fails the real core alone: a test's bundle holds a few sources, not all.
  const { fits, line, folders, forbidden, stale, holds } = coreSize(resolve('dist'))
  // A feature's file moved into what the core holds, judged from the change's base.
  const base = process.env.TRILLION3D_BASE_REF ?? 'develop'
  const moves = holds ? featureMoves(renamesSince(base), holds) : []
  console.log([line, ...forbidden, ...stale, ...moves, ...folders].join('\n'))
  if (ci && process.versions.node !== ci)
    console.log(
      `Measured with Node ${process.versions.node}, not CI's ${ci}: its zlib compresses otherwise, ` +
        `so this size is not the one CI measures (install Node ${ci} with nvm to read CI's).`,
    )
  if (!fits || stale.length || moves.length) process.exit(1)
}
