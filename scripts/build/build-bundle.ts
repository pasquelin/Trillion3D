#!/usr/bin/env node
// The CDN bundle, a step of `pnpm run build` after the `tsc` output it bundles: the browser entry
// as one minified ES module, `dist/trillion3d.module.js`, with its source map. Beside it, at the
// root of `dist/`, what it starts or fetches by its own URL (`besideModule`, `import.meta.url`):
// the workers, each one standalone module, the WebAssembly modules, and the optional
// families' chunks, fetched on first use (`bundle-fold.ts`). A page loads it with one import.
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { build, type BuildOptions } from 'esbuild'
import { CHUNK_PREFIX, CORE_ENTRY, foldPlugin } from './bundle-fold.ts'
import { BUNDLE_SOURCES, bundleSources } from './core-sources.ts'
import { BUILT_RESOURCES } from './built-resources.ts'

/** The core module a page imports. */
export const BUNDLE_ENTRY = 'trillion3d.module.js'

/** The workers, each bundled standalone from its entry module, as `dist/` names it. */
export const WORKERS = [
  'sdk-browser/src/geometry/work/pageWorker.js',
  'sdk-browser/src/geometry/integration/pageIntegrationWorker.js',
  'sdk-browser/src/physics/physicsWorker.js',
  'sdk-browser/src/session/world/benchmarkWorker.js',
  'sdk-browser/src/compiler/compilerHostWorker.js',
  'sdk-browser/src/compiler/compilerThreadWorker.js',
]
const MODULES = [
  'sdk-browser/src/wasm/kernels.wasm',
  'sdk-browser/src/gpu/noise/blueNoise.bin',
  'sdk-browser/src/lighting/direct/skinTable.bin',
  'sdk-browser/src/modules/sky/clouds/cloudPattern.bin',
  'sdk-browser/src/modules/sky/clouds/cloudNoise.bin',
  'sdk-browser/src/physics/joltPhysics.wasm',
  'sdk-browser/src/physics/joltPhysicsThreads.wasm',
]

/** Whether `name`, a file at the root of `dist/`, is one this step writes. */
const written = (name: string) =>
  name.startsWith(CHUNK_PREFIX) ||
  name.startsWith(BUNDLE_ENTRY) ||
  [...WORKERS, ...MODULES, ...BUILT_RESOURCES].some((path) => name.startsWith(basename(path)))

/** Removes an earlier build's bundle, before the build fingerprints `dist/`
 *  (`write-build-provenance.ts`), which describes the unbundled modules alone. */
export function cleanBundle(dist: string) {
  if (!existsSync(dist)) return
  for (const entry of readdirSync(dist, { withFileTypes: true }))
    if (entry.isFile() && written(entry.name)) rmSync(join(dist, entry.name))
}

/** A character a shader comment line may hold: none of a backtick, a `$` or a backslash (an
 *  escape, which may be a line break), but an escaped backtick; never the start of a nested
 *  block comment's opening or closing. */
const COMMENT_CHAR = String.raw`(?:(?!\*\/|\/\*)[^\n\x60$\\]|\\\x60)`

/** A block comment of a shader text (WGSL) from a line's start to a line's end, `/*!` apart. */
const SHADER_COMMENT_BLOCK = new RegExp(
  String.raw`\n[ \t]*\/\*(?!!)(?:${COMMENT_CHAR}|\n)*?\*\/[ \t]*(?=\n)`,
  'g',
)
const SHADER_COMMENT_LINE =
  /\n[ \t]*\/\/(?![#!]|[^\n]*(?:@license|@preserve|\*\/))[^\n`$\\]*(?=\n)/g
const LICENCE = /@license|@preserve/

/**
 * `source`, a minified bundle file, without the comments of its shader texts (WGSL) that fill
 * their lines, the one place a line of minified code starts: the block comments from a line's
 * start to a line's end (`SHADER_COMMENT_BLOCK`), then the comment lines. The shader compiler
 * never reads them, so the device builds the very same program, and a page downloads none of them.
 * A line holding a backtick, a `$` or a backslash (an escaped backtick apart), starting `//#` (the
 * source map's URL) or `//!`, ending a block comment it may sit in, or naming a licence is kept,
 * so is a block comment that nests another, opens with `/*!` or names a licence. Every line keeps
 * its place: the source map stays true.
 */
export const stripShaderComments = (source: string) =>
  source
    .replace(SHADER_COMMENT_BLOCK, (block) =>
      LICENCE.test(block) ? block : block.replace(/[^\n]+/g, ''),
    )
    .replace(SHADER_COMMENT_LINE, '\n')

/** Run by `build.ts` after `cleanBundle`, which the build provenance needs first. */
async function buildBundle(dist: string) {
  const common: BuildOptions = {
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    sourcemap: true,
    outdir: dist,
    logLevel: 'warning',
  }
  const [core] = await Promise.all([
    build({
      ...common,
      entryPoints: { [BUNDLE_ENTRY.replace(/\.js$/, '')]: join(dist, CORE_ENTRY) },
      splitting: true,
      chunkNames: `${CHUNK_PREFIX}[name]-[hash]`,
      plugins: [foldPlugin(dist)],
      metafile: true, // the sources of each file, which the size gate lists (`core-sources.ts`)
    }),
    // A worker runs alone: nothing it holds is shared with the page's module.
    build({
      ...common,
      entryNames: '[name]',
      entryPoints: WORKERS.map((path) => join(dist, path)),
    }),
  ])
  for (const name of readdirSync(dist))
    if (name.endsWith('.js') && written(name)) {
      const path = join(dist, name)
      writeFileSync(path, stripShaderComments(readFileSync(path, 'utf8')))
    }
  for (const path of [
    ...MODULES,
    ...BUILT_RESOURCES.filter((built) => existsSync(join(dist, built))),
  ])
    copyFileSync(join(dist, path), join(dist, basename(path)))
  writeFileSync(join(dist, BUNDLE_SOURCES), JSON.stringify(bundleSources(core.metafile, dist)))
}

if (import.meta.main) await buildBundle(resolve('dist'))
