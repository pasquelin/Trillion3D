#!/usr/bin/env node
// The CDN bundle, a step of `pnpm run build` after the `tsc` output it bundles: the browser entry
// as one minified ES module, `dist/trillion3d.module.js`, with its source map. Beside it, at the
// root of `dist/`, what it starts (`besideModule`): the workers, each one standalone module, and the
// optional families' chunks, fetched on first use (`bundle-fold.ts`). What it fetches by its own
// URL (`import.meta.url`), the WebAssembly modules and the data files (`RESOURCES`), it names where
// the module tree ships them, their one copy in the package (`rebasedUrls`). A page loads it with
// one import. Beside them, the files only modules ask (`BUNDLE_MODULES`), which a host may leave out,
// and the files a page fetches before the module runs (`BUNDLE_PRELOAD`), which a host may preload.
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { build, type BuildOptions, type Metafile, type Plugin } from 'esbuild'
import {
  CHUNK_PREFIX,
  CORE_ENTRY,
  FAMILY_CHUNKS_DEFINE,
  FAMILY_MODULES,
  PLACEHOLDER,
  chunkPlaceholders,
  familyChunks,
  foldPlugin,
  rendererMember,
  rendererModule,
  staticClosure,
  type Family,
} from './bundle-fold.ts'
import { sharedBeside, type SharedHost } from './bundle-hoist.ts'
import { writeNamesOnce } from './bundle-names.ts'
import { ownUrlsPlugin } from './bundle-rewrite.ts'
import { BUNDLE_SOURCES, bundleSources, covers } from './core-sources.ts'
import { NOT_IN_RENDERER } from './not-in-renderer.ts'
import { BUILT_RESOURCES } from './built-resources.ts'
import { filesOfModules, moduleRoots } from './module-files.ts'
import { WORKERS } from './workers.ts'
import { underFolder } from '../git/repository-files.ts'

/** The core module a page imports. */
export const BUNDLE_ENTRY = 'trillion3d.module.js'

/** Beside the CDN bundle, the files of `dist/` only modules ask, each with the modules that ask it
 *  (`bundleModules`): `{ "<file>": ["<module>", …] }`. The package ships it: a host leaves a file
 *  out when every module listed for it is off. */
export const BUNDLE_MODULES = 'trillion3d.module.js.modules.json'

/** The file beside a module a build wrote, `module`, naming in load order the files a page fetches
 *  before that module runs (`entryPreload`), by their paths under the folder written: a page
 *  preloads each (`<link rel="modulepreload">`), so they download from its first bytes. */
export const preloadManifest = (module: string) => `${module}.preload.json`

/** Beside the CDN bundle, the files a page fetches before it runs (`preloadManifest`). */
export const BUNDLE_PRELOAD = preloadManifest(BUNDLE_ENTRY)

/** The resources a page fetches, by their built path under `dist/`, where the bundle names them. */
export const RESOURCES = [
  'sdk-browser/src/wasm/kernels.wasm',
  'sdk-browser/src/gpu/noise/blueNoise.bin',
  'sdk-browser/src/lighting/direct/skinTable.bin',
  'sdk-browser/src/modules/sky/clouds/cloudPattern.bin',
  'sdk-browser/src/modules/sky/clouds/cloudNoise.bin',
  'sdk-browser/src/physics/joltPhysics.wasm',
  'sdk-browser/src/physics/joltPhysicsThreads.wasm',
]

/** Whether `name`, a file at the root of `dist/`, is one this step writes, or a copy of a resource
 *  an earlier build wrote there. */
const written = (name: string) =>
  name.startsWith(CHUNK_PREFIX) ||
  name.startsWith(BUNDLE_ENTRY) ||
  [...WORKERS, ...RESOURCES, ...BUILT_RESOURCES].some((path) => name.startsWith(basename(path)))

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

/** The chunk the build made for each module it took as an entry, the page's or one a dynamic
 *  import asks (a family's), as `metafile` names them, both by their path under `dist`, where the
 *  build bundles its own modules: a family's module (`FAMILY_MODULES`) names its chunk exactly,
 *  where two chunks of modules of one base name share their name but its hash. */
export function entryChunks(metafile: Pick<Metafile, 'outputs'>, dist: string) {
  return new Map(
    Object.entries(metafile.outputs).flatMap(([file, { entryPoint }]) =>
      entryPoint ? [[underFolder(dist, entryPoint), underFolder(dist, file)] as const] : [],
    ),
  )
}

/**
 * The files of the bundle at `dist` only modules ask, each with the modules that ask it
 * (`filesOfModules`): the core's outputs as `metafile` lists them, named under `dist`, from the
 * page's entry; each module's families by the chunks the build made of them (`entryChunks`), its
 * workers by the names they take beside the bundle and its resources by their path in the module
 * tree, where the bundle names them (`rebasedUrls`): no import reaches either.
 */
export function bundleModules(metafile: Pick<Metafile, 'outputs'>, dist: string) {
  const outputs = Object.fromEntries(
    Object.entries(metafile.outputs).map(([file, { imports }]) => [
      underFolder(dist, file),
      { imports: imports.map((link) => ({ ...link, path: underFolder(dist, link.path) })) },
    ]),
  )
  const beside = (path: string) => [basename(path)]
  const entries = entryChunks(metafile, dist)
  const chunks = (family: Family) =>
    familyChunks(dist, family, entries).flatMap(({ chunk }) => (chunk ? [chunk] : []))
  return filesOfModules(
    outputs,
    moduleRoots(BUNDLE_ENTRY, { family: chunks, worker: beside, resource: (path) => [path] }),
  )
}

/** What every file of the bundle at `dist` is built with: one minified ES module, its source map
 *  beside it. The map carries no copy of the sources (`sourcesContent`): it names each module by
 *  its path under `dist`, where the package ships it, and a debugger reads it there; the copies
 *  weighed as much as the package's code. */
export const bundleOptions = (dist: string): BuildOptions => ({
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  sourcesContent: false,
  outdir: dist,
  logLevel: 'warning',
})

/** The build of the core at `dist`: the page's entry, its families' chunks and the chunks they
 *  share, each family's chunk named in the core by a placeholder (`chunkPlaceholders`); `hoisted`,
 *  the modules the renderer's families share beside it, written into the renderer's chunk
 *  (`rendererShared`). */
export const coreOptions = (dist: string, hoisted: readonly string[] = []) =>
  ({
    ...bundleOptions(dist),
    entryPoints: { [BUNDLE_ENTRY.replace(/\.js$/, '')]: join(dist, CORE_ENTRY) },
    splitting: true,
    chunkNames: `${CHUNK_PREFIX}[name]-[hash]`,
    plugins: [foldPlugin(dist, hoisted)],
    define: { [FAMILY_CHUNKS_DEFINE]: JSON.stringify(chunkPlaceholders()) },
    metafile: true, // the sources of each file, which the size gate lists (`core-sources.ts`)
  }) satisfies BuildOptions

/** The files a page fetches before the entries of `options` run: each entry's output and every file
 *  it imports statically (`staticClosure`), in the build `metafile` made, in load order, by their
 *  paths under the folder written (`outdir`). A family, imported on demand, is left out. */
function entryPreload(metafile: Pick<Metafile, 'outputs'>, options: BuildOptions) {
  const root = options.absWorkingDir ?? process.cwd()
  const outdir = resolve(root, options.outdir ?? '.')
  const entries = new Set(
    Object.values(options.entryPoints ?? {}).map((point: string | { in: string }) =>
      resolve(root, typeof point === 'string' ? point : point.in),
    ),
  )
  const files = new Set<string>()
  for (const [file, { entryPoint }] of Object.entries(metafile.outputs))
    if (entryPoint !== undefined && entries.has(resolve(root, entryPoint)))
      for (const one of staticClosure(metafile.outputs, file)) files.add(one)
  return [...files].map((file) => relative(outdir, resolve(root, file)).replaceAll('\\', '/'))
}

/**
 * A build of `options` whose host takes the modules its members share beside it: a first build,
 * written nowhere, finds them (`sharedBeside`, read from where `options` builds, those the host may
 * not hold apart), and the build made of `plugins` given them writes them into the host's file.
 * The engine's bundle hosts in its renderer what the renderer's families share (`coreBuild`); a
 * host that builds the engine from its sources may host in its core what every family shares.
 * `preload`, the files a page fetches before the build's entries run (`entryPreload`).
 */
export async function hostedBuild(
  options: BuildOptions & { metafile: true },
  plugins: (hoisted: readonly string[]) => Plugin[],
  host: Omit<SharedHost, 'root'>,
) {
  const root = options.absWorkingDir ?? process.cwd()
  const first = await build({ ...options, write: false, plugins: plugins([]) })
  const hoisted = sharedBeside(first.metafile, { ...host, root })
  const result = await build({ ...options, plugins: plugins(hoisted) })
  return { hoisted, result, preload: entryPreload(result.metafile, options) }
}

/** Whether the renderer may hold `path`, a module under `dist`: no group of the sources it must
 *  never hold covers it (`NOT_IN_RENDERER`), but the sources a group lets it hold. */
function rendererMay(dist: string) {
  return (path: string) => {
    const source = relative(dist, path).replaceAll('\\', '/')
    return NOT_IN_RENDERER.every(
      ({ under, held }) => !covers(under, source) || held.includes(source),
    )
  }
}

/** The core's build at `dist`, its renderer holding what the renderer's families share beside it
 *  (`hostedBuild`): the renderer one file and the chunks it shares with the families no image
 *  asks, where each set of rows that shared a module made one. */
const coreBuild = (dist: string) =>
  hostedBuild(coreOptions(dist), (hoisted) => coreOptions(dist, hoisted).plugins, {
    host: rendererModule(dist),
    member: rendererMember(dist),
    may: rendererMay(dist),
  })

/**
 * The writing of each family's chunk, as the core's build at `dist` named it (`metafile`), in place
 * of its placeholder (`chunkPlaceholders`): `text` a file's source with every placeholder of a
 * family the build made a chunk of replaced, `unwritten` those no file held so far — a table the
 * core lost. A family whose module the core holds has its placeholder blanked, spaces as many: the
 * table names no chunk for it, and the runtime knows nothing of the placeholders. The chunk lands
 * beside the module that holds the table — the import of each chunk is in that module too, so its
 * hash already depends on theirs.
 */
export function filledChunkNames(dist: string, metafile: Pick<Metafile, 'outputs'>) {
  const entries = entryChunks(metafile, dist)
  const placeholders = chunkPlaceholders()
  const names = new Map<string, string>()
  const chunks = new Set<string>()
  for (const family of Object.keys(FAMILY_MODULES) as Family[]) {
    const [{ chunk }] = familyChunks(dist, family, entries)
    const placeholder = placeholders[family]
    if (chunk && chunk.length !== placeholder.length)
      throw new Error(`${chunk}: not as long as its placeholder ${placeholder}`)
    names.set(placeholder, chunk ?? ' '.repeat(placeholder.length))
    if (chunk) chunks.add(chunk)
  }
  const seen = new Set<string>()
  return {
    // One pass over each file: every placeholder has the same shape (`PLACEHOLDER`).
    text: (source: string) =>
      source.replace(PLACEHOLDER, (placeholder) => {
        const name = names.get(placeholder) ?? placeholder
        seen.add(name)
        return name
      }),
    unwritten: () => [...chunks].filter((chunk) => !seen.has(chunk)),
  }
}

/** Run by `build.ts` after `cleanBundle`, which the build provenance needs first. */
async function buildBundle(dist: string) {
  const common = bundleOptions(dist)
  const [{ result: core, preload }] = await Promise.all([
    coreBuild(dist),
    // A worker runs alone: nothing it holds is shared with the page's module.
    build({
      ...common,
      entryNames: '[name]',
      entryPoints: WORKERS.map((path) => join(dist, path)),
      plugins: [ownUrlsPlugin(dist)],
    }),
  ])
  const chunks = filledChunkNames(dist, core.metafile)
  for (const name of readdirSync(dist))
    if (name.endsWith('.js') && written(name)) {
      const path = join(dist, name)
      writeFileSync(path, stripShaderComments(chunks.text(readFileSync(path, 'utf8'))))
    }
  const unwritten = chunks.unwritten()
  if (unwritten.length) throw new Error(`no table of the bundle names ${unwritten.join(', ')}`)
  writeNamesOnce(dist, core.metafile, BUNDLE_ENTRY)
  writeFileSync(join(dist, BUNDLE_SOURCES), JSON.stringify(bundleSources(core.metafile, dist)))
  writeFileSync(join(dist, BUNDLE_MODULES), JSON.stringify(bundleModules(core.metafile, dist)))
  writeFileSync(join(dist, BUNDLE_PRELOAD), JSON.stringify(preload))
}

if (import.meta.main) await buildBundle(resolve('dist'))
