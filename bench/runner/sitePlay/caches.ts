// The scene caches a play serves with another engine than the site's (`tree.ts`). The built site's
// caches are compiled by the native compiler of the site's own pinned engine; an engine whose cache
// format moved since cannot read them, and a play of two engines must give each the caches its own
// compiler writes. So every cache the page loads is compiled again by the native compiler of the
// engine played — the program whose implementation hash is that of the engine's sources
// (`nativeCompilerOf`), found in the engine played or in any worktree of this repository — with the
// site's own recipe (`COOKED_SCENES` of `scripts/site-caches.ts`, its arguments made by
// `scripts/native-compiler.ts`, both read on the engine played: `readSiteOnEngine`), from the built
// site's sources, into a folder of the play's own outside the site (`cacheStore`), one per compiler
// hash, those of compilers built no more removed after each play (`pruneStore`). A cache
// is served again while its stamp holds (`stampOf`: the recipe, the arguments the compiler is given
// and the modules that make them, the sources); any change compiles it again in its place. The
// site's repository is never written.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  type Stats,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { git, mainCheckout } from '../../../scripts/git/git-paths.ts'
import { compilerFileName } from '../../../packages/sdk-node/src/compiler/platform.mts'
import { readSiteOnEngine } from '../../dawn/page/sitePage.ts'
import {
  compilerWords,
  IMPLEMENTATION_HASH,
  nativeCompilerHashes,
  nativeCompilerOf,
  type EngineSources,
  type NativeCompiler,
} from './compiler.ts'

/** What a refusal of the play's caches is named. */
const REFUSED = 'SITE_PLAY_CACHES'
/** The site's recipe of its scene caches, and its maker of the compiler's arguments. */
const SITE_CACHES = 'scripts/site-caches.ts'
const SITE_COMPILER = 'scripts/native-compiler.ts'
/** What a site's module names a file of the engine it is read on by (`engineImport`). */
const ENGINE_IMPORT = '#engine/'
/** Where the site keeps its downloaded sources, from its root (`downloadPath`). */
const SITE_DOWNLOADS = '.scenes'
/** The native compiler's program, from an engine's root. */
const PROGRAM = join('packages', 'asset-compiler-rust', 'target', 'release')
/** The stamp written beside a compiled cache, last: a cache without it is compiled again. */
const STAMP = 'compiled-with.json'
/** The heavy step a compile runs in (`heavy-step.ts`), and the compile it runs (`compileJob.ts`). */
const HEAVY_STEP = join(REPOSITORY_ROOT, 'scripts', 'native', 'heavy-step.ts')
const COMPILE_JOB = join(import.meta.dirname, 'compileJob.ts')

/** A scene of the site's recipe (`CookedScene`): its folder under the site's root, its source
 *  from there, the folder of its cache (`cache` when unnamed), a download for a source too heavy
 *  for git, and the compile's own options, passed through as the site passes them. */
export interface SiteScene {
  directory: string
  source: string
  cache?: string
  download?: { file: string; sha256: string }
  [option: string]: unknown
}

/** The cache folder of `scene` as the built site serves it: its folder under `site/`, then its
 *  cache's. */
export const servedCache = ({ directory, cache = 'cache' }: SiteScene) =>
  `${directory.replace(/^site\//, '')}/${cache}`

/** What may open a path the page writes. */
const QUOTES = `'"\``
/** What the page writes before a served path: none, or the folders it climbs from. */
const LEADS = ['', '/', './', '../', '../../', '../../../']

/**
 * Every path to a compiled cache the page `text` writes: the string before each `/native/`, back to
 * the quote that opens it, a template's `${…}` kept whole. A path the line does not open with a
 * quote comes back as it is written, so it explains no scene.
 */
function cachePaths(text: string) {
  const paths: string[] = []
  for (let at = text.indexOf('/native/'); at >= 0; at = text.indexOf('/native/', at + 1)) {
    let depth = 0
    let start = at - 1
    for (; start >= 0 && text[start] !== '\n'; start--) {
      const char = text[start]!
      if (char === '}') depth++
      else if (char === '{') depth--
      else if (depth === 0 && QUOTES.includes(char)) break
    }
    paths.push(text.slice(start + 1, at))
  }
  return paths
}

/** The path `path` as written parts and the `${…}` between them: `parts` has one more entry. */
function templateParts(path: string) {
  const parts = ['']
  for (let at = 0; at < path.length; at++) {
    if (!path.startsWith('${', at)) {
      parts[parts.length - 1] += path[at]
      continue
    }
    let depth = 0
    for (; at < path.length; at++) {
      if (path[at] === '{') depth++
      else if (path[at] === '}' && --depth === 0) break
    }
    parts.push('')
  }
  return parts
}

/**
 * Whether the page `text` writes `word` between two quotes of a kind. A word with no quote is one
 * only between two quotes of that kind in a row: every such string is read once, into a set, and
 * not searched for again in the whole page for each word asked.
 */
function quotedIn(text: string) {
  const words = new Set<string>()
  for (const quote of QUOTES)
    for (let at = text.indexOf(quote); at >= 0;) {
      const end = text.indexOf(quote, at + 1)
      if (end < 0) break
      words.add(quote + text.slice(at + 1, end) + quote)
      at = end
    }
  return (word: string) =>
    [...QUOTES].some((quote) =>
      word.includes(quote) ? text.includes(quote + word + quote) : words.has(quote + word + quote),
    )
}

/**
 * Whether the path `parts` (`templateParts`) the page writes may be `served`: its written parts in
 * their places, each `${…}` a string the page writes between quotes (`quoted`, of `quotedIn`) — a
 * constant it joins (`${SCENE}cache`), a word of a list or a map (`interchange-${format}`,
 * `${BAKES[bake]}`).
 */
function mayBe(parts: readonly string[], served: string, quoted: (word: string) => boolean) {
  const matches = (whole: string) => {
    const from = (k: number, at: number): boolean => {
      if (!whole.startsWith(parts[k]!, at)) return false
      const next = at + parts[k]!.length
      if (k === parts.length - 1) return next === whole.length
      for (let end = next + 1; end <= whole.length; end++)
        if (quoted(whole.slice(next, end)) && from(k + 1, end)) return true
      return false
    }
    return from(0, 0)
  }
  return LEADS.some((lead) => matches(lead + served))
}

/**
 * The scenes of `scenes` whose cache the page `text` loads: every path to a cache it writes
 * (`cachePaths`) may be the served cache of each scene it names (`mayBe`), whole
 * (`…/long-district/cache/native/…`) or built (`${SCENE}cache/native/…`,
 * `interchange-${format}/cache/native/…`). Refused, by name, where a path names no scene of the
 * recipe: the built site's cache, another engine's, would be served without a word.
 */
export function pageScenes(text: string, scenes: Readonly<Record<string, SiteScene>>) {
  const loaded = new Set<SiteScene>()
  const quoted = quotedIn(text)
  for (const path of cachePaths(text)) {
    const parts = templateParts(path)
    const named = Object.values(scenes).filter((scene) => mayBe(parts, servedCache(scene), quoted))
    if (!named.length)
      throw new Error(
        `${REFUSED}: the page loads ${path}/native/…, which names no scene of the site's recipe ` +
          `(COOKED_SCENES): the built site's cache, compiled by another engine, would be served`,
      )
    for (const scene of named) loaded.add(scene)
  }
  return Object.values(scenes).filter((scene) => loaded.has(scene))
}

/** The folder every play's compiled caches lie in: the main checkout's `.mesure/`, which every
 *  worktree shares, so a cache is compiled once for every engine with the same compiler and
 *  recipe; an engine whose recipe differs compiles it again in its place. */
function cacheStore(cwd = REPOSITORY_ROOT) {
  return join(mainCheckout(cwd), '.mesure', 'site-play-caches')
}

/** Where the caches compiled by `compiler` lie under `store`: one folder per compiler hash, laid
 *  out as the site's root is. Not one per engine: the stamp says what made each cache. */
const compilerStore = (store: string, compiler: { hash: string }) => join(store, compiler.hash)

/**
 * Removes from `store` the folders named by a compiler hash (`compilerStore`,
 * `IMPLEMENTATION_HASH`) no compiler of `candidates` is of any more (`nativeCompilerHashes`),
 * `kept`'s always left, and nothing goes while a compiler could not be asked: every `build:native` of changed sources would otherwise leave a whole set
 * of caches behind. Only a folder of the store named by a hash is removed, its links never
 * followed; anything else in it is left as it is.
 */
function pruneStore(store: string, kept: string, candidates: readonly { file: string }[]) {
  const stale = readdirSync(store).filter(
    (name) =>
      name !== kept && IMPLEMENTATION_HASH.test(name) && lstatSync(join(store, name)).isDirectory(),
  )
  if (!stale.length) return
  const built = nativeCompilerHashes(candidates)
  if (!built) return
  for (const name of stale)
    if (!built.has(name)) rmSync(join(store, name), { recursive: true, force: true })
}

/** The native compiler programs that may be the engine's at `root`: its own build, then those of
 *  every worktree of this repository. */
function programCandidates(root: string, name: string, cwd = REPOSITORY_ROOT) {
  const trees = git(cwd, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length))
  return [
    { from: 'the engine played', file: join(root, PROGRAM, name) },
    ...trees
      .filter((tree) => resolve(tree) !== resolve(root))
      .map((tree) => ({ from: `the worktree ${tree}`, file: join(tree, PROGRAM, name) })),
  ]
}

/** What a stamp holds of the file at `path`: its path, size and time (`stat`). */
const fileLine = (path: string, stat: Stats) => `${path} ${stat.size} ${stat.mtimeMs}`

/** Every file under `dir`, by its path from there, with its size and time: what a stamp holds of
 *  a scene's sources. Hidden files are left out, as the site's stamp leaves them. */
function filesOf(dir: string) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter((path) => !path.split('/').some((part) => part.startsWith('.')))
    .sort()
    .flatMap((path) => {
      const stat = statSync(join(dir, path))
      return stat.isFile() ? [fileLine(path, stat)] : []
    })
}

/** What a module imports from a file of its own: a static import, an export from, a dynamic one. */
const IMPORTS = /\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g

/**
 * The hash of the modules that make the compiler's arguments: the site's `SITE_COMPILER` and every
 * module of the site or of the engine `engine` it imports, through them (`#engine/…` read in the
 * engine, as `readSiteOnEngine` reads it). Packages and Node's own are left out. Each module is
 * named by its path from the root it is read in (`site:…`, `engine:…`), never where that root lies:
 * an engine played from a commit is laid out in a new folder at every play, and two worktrees of
 * the same compiler share its caches.
 */
function makersHash(site: string, engine: string) {
  const digest = createHash('sha256')
  const seen = new Set<string>()
  const read = (file: string, root: { name: string; dir: string }) => {
    if (seen.has(file) || !existsSync(file)) return
    seen.add(file)
    const text = readFileSync(file, 'utf8')
    digest
      .update(`${root.name}:${relative(root.dir, file)}`)
      .update(Buffer.of(0))
      .update(text)
      .update(Buffer.of(0))
    for (const [, specifier] of text.matchAll(IMPORTS))
      if (specifier!.startsWith(ENGINE_IMPORT))
        read(join(engine, specifier!.slice(ENGINE_IMPORT.length)), { name: 'engine', dir: engine })
      else if (specifier!.startsWith('.')) read(resolve(dirname(file), specifier!), root)
  }
  read(join(site, SITE_COMPILER), { name: 'site', dir: site })
  return digest.digest('hex')
}

/** What compiles one cache: the options the site's `compileFullCache` is given. */
type CompileJob = Record<string, unknown>

/** Runs the compile `jobs` (one, or several in turn) of the site `site` read on `engine` in a
 *  process of their own (`compileJob.ts`), with `stdio`, through `wrap` (the command before it,
 *  none by default). */
function runJob(
  { site, engine }: { site: string; engine: string },
  jobs: CompileJob | readonly CompileJob[],
  stdio: 'inherit' | 'pipe',
  wrap: readonly string[] = [],
) {
  const args = [
    ...wrap,
    process.execPath,
    COMPILE_JOB,
    REFUSED,
    site,
    engine,
    SITE_COMPILER,
    JSON.stringify(jobs),
  ]
  const run = spawnSync(args[0]!, args.slice(1), { stdio, encoding: 'utf8' })
  if (run.error) throw run.error
  const what = [jobs]
    .flat()
    .map((job) => `${String(job.cache)} in ${String(job.cwd)}`)
    .join(', ')
  if (run.status !== 0)
    throw new Error(
      `${REFUSED}: the compile of ${what} failed ` +
        `(status ${run.status}, signal ${run.signal})${run.stderr ? `: ${run.stderr.trim()}` : ''}`,
    )
}

/**
 * The arguments the site's `compileFullCache` gives the compiler for each of `jobs`, as it would
 * give them: read from programs of the play's own put in the compiler's place, which write them
 * and do nothing else, the site's modules read afresh — every job in one process (`runJob`), not
 * one per scene.
 */
function compilerArguments(where: { site: string; engine: string }, jobs: readonly CompileJob[]) {
  const dir = mkdtempSync(join(tmpdir(), 'site-play-arguments-'))
  try {
    const recorded = jobs.map((job, index) => {
      const out = join(dir, `arguments-${index}`)
      const recorder = join(dir, `record-${index}`)
      writeFileSync(recorder, `#!/bin/sh\nprintf '%s\\0' "$@" > '${out}'\n`)
      chmodSync(recorder, 0o755)
      return { out, job: { ...job, executable: recorder, stdio: 'ignore' } }
    })
    runJob(
      where,
      recorded.map(({ job }) => job),
      'pipe',
    )
    return recorded.map(({ out }) => readFileSync(out, 'utf8').split('\0').slice(0, -1))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The stamp of `scene`'s cache compiled by `compiler` from `sources` (`filesOf`'s lines): its
 *  recipe (the output's own options left out), the compiler's hash, the arguments it is given
 *  (`compilerArguments`), the modules that make them (`makersHash`) and the sources' files. */
const stampOf = (
  scene: SiteScene,
  compiler: { hash: string },
  { args, makers, sources }: { args: string[]; makers: string; sources: string[] },
) => {
  const { stdio: _, ...recipe } = scene
  return JSON.stringify({ recipe, compiler: compiler.hash, args, makers, sources })
}

/** Makes `link` point at `target`: a link that points elsewhere, or at nothing, is made again. */
function linkTo(target: string, link: string) {
  let held: string | null = null
  try {
    held = lstatSync(link).isSymbolicLink() ? readlinkSync(link) : link
  } catch {
    // No entry at `link` yet.
  }
  if (held === target) return
  if (held !== null) rmSync(link, { force: true })
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(target, link)
}

/**
 * The compile of `scene` by `compiler` into `store` (`compilerStore`), laid out as the site's root:
 * the scene's folder holds a link to its sources in the built site `built` — the downloads' folder
 * a link to the site's own `SITE_DOWNLOADS` —, made here. Returns the cache's folder `into`, the
 * `job` its compile is given, and the `sources` its stamp holds (`filesOf`'s lines).
 */
function sceneCompile(
  scene: SiteScene,
  {
    site,
    built,
    store,
    compiler,
  }: { site: string; built: string; store: string; compiler: NativeCompiler },
) {
  const { directory, download, cache = 'cache', ...options } = scene
  const folder = join(store, directory)
  let sources: string[]
  if (download) {
    const downloads = join(site, SITE_DOWNLOADS)
    linkTo(downloads, join(store, SITE_DOWNLOADS))
    sources = [fileLine(download.file, statSync(join(downloads, download.file)))]
  } else {
    const source = join(built, dirname(servedCache(scene)), 'source')
    linkTo(source, join(folder, 'source'))
    sources = filesOf(source)
  }
  mkdirSync(folder, { recursive: true })
  const job: CompileJob = { ...options, cwd: folder, cache, executable: compiler.file }
  return { into: join(folder, cache), job, sources }
}

/**
 * The cache of `scene` (`sceneCompile`), compiled from nothing unless its stamp (`stampOf`, with
 * the arguments `args` the compiler is given) is the one it would be written with. The compile
 * runs as a heavy step in a process of its own (`runJob` through `HEAVY_STEP`): only that process
 * waits for the machine and is lowered, never the play that measures after it. Returns whether it
 * was compiled now.
 */
function compiledCache(
  scene: SiteScene,
  { into, job, sources }: ReturnType<typeof sceneCompile>,
  {
    site,
    engine,
    compiler,
    makers,
    args,
  }: { site: string; engine: string; compiler: NativeCompiler; makers: string; args: string[] },
) {
  const stampFile = join(into, STAMP)
  const stamp = stampOf(scene, compiler, { args, makers, sources })
  if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp) return false
  rmSync(into, { recursive: true, force: true })
  runJob({ site, engine }, job, 'inherit', [
    process.execPath,
    HEAVY_STEP,
    `site play caches ${servedCache(scene)}`,
  ])
  rmSync(join(into, 'native', '.lock'), { force: true })
  writeFileSync(stampFile, stamp)
  return true
}

/** A cache a play serves: the path the page loads it at, the folder it is served from, and in
 *  words what compiled it. */
export interface ServedCache {
  path: string
  folder: string
  words: string
}

/**
 * The caches the page `text` loads (`pageScenes`), each compiled for the engine at `engine`
 * (`sources`) by its own native compiler (`nativeCompilerOf` of `programs`, by default
 * `programCandidates`) into `store` (`cacheStore`), from the built site `built` of `site`, with the
 * site's recipe read on that engine. Refused, by name, where the page loads a cache and no native
 * compiler of the engine is built: never the site's caches, which another engine compiled.
 */
export async function pageCaches(
  text: string,
  {
    site,
    built,
    engine,
    sources,
    store,
    programs,
  }: {
    site: string
    built: string
    engine: string
    sources: EngineSources
    store?: string
    programs?: readonly { from: string; file: string }[]
  },
): Promise<ServedCache[]> {
  readSiteOnEngine(site, engine, REFUSED)
  const { COOKED_SCENES } = (await import(pathToFileURL(join(site, SITE_CACHES)).href)) as {
    COOKED_SCENES: Record<string, SiteScene>
  }
  const scenes = pageScenes(text, COOKED_SCENES)
  if (!scenes.length) return []
  const name = compilerFileName(process.platform)
  const candidates = programs ?? programCandidates(engine, name)
  const compiler = await nativeCompilerOf(name, candidates, sources)
  if ('withheld' in compiler)
    throw new Error(`${REFUSED}: the page loads scene caches, and ${compilerWords(compiler)}`)
  const root = store ?? cacheStore()
  const into = compilerStore(root, compiler)
  const makers = makersHash(site, engine)
  const compiles = scenes.map((scene) =>
    sceneCompile(scene, { site, built, store: into, compiler }),
  )
  const args = compilerArguments(
    { site, engine },
    compiles.map(({ job }) => job),
  )
  const served = scenes.map((scene, index) => {
    const compile = compiles[index]!
    const folder = compile.into
    const compiled = compiledCache(scene, compile, {
      site,
      engine,
      compiler,
      makers,
      args: args[index]!,
    })
    const path = servedCache(scene)
    const how = compiled ? 'compiled now' : 'compiled before'
    return {
      path,
      folder,
      words: `${path} ${how} by ${compilerWords(compiler)}, in ${relative(root, folder)}`,
    }
  })
  // The served hash's folder holds its caches: the folders of compilers built no more go.
  pruneStore(root, compiler.hash, candidates)
  return served
}
