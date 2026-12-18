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
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { compilerFileName } from '../../../packages/sdk-node/src/compiler/platform.mts'
import { readSiteOnEngine } from '../../dawn/page/sitePage.ts'
import {
  compilerWords,
  nativeCompilerOf,
  type EngineSources,
  type NativeCompiler,
} from './compiler.ts'
import { cacheStore, compilerStore, programCandidates, pruneStore } from './cacheStore.ts'
import {
  compilerArguments,
  fileLine,
  filesOf,
  makersHash,
  runJob,
  stampOf,
  type CompileJob,
} from './cacheStamp.ts'
import { pageScenes, REFUSED, servedCache, type SiteScene } from './pageScenes.ts'

/** The site's recipe of its scene caches. */
const SITE_CACHES = 'scripts/site-caches.ts'
/** Where the site keeps its downloaded sources, from its root (`downloadPath`). */
const SITE_DOWNLOADS = '.scenes'
/** The stamp written beside a compiled cache, last: a cache without it is compiled again. */
const STAMP = 'compiled-with.json'
/** The heavy step a compile runs in (`heavy-step.ts`), and the compile it runs (`compileJob.ts`). */
const HEAVY_STEP = join(REPOSITORY_ROOT, 'scripts', 'native', 'heavy-step.ts')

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
