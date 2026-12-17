// The scene caches a play serves with another engine than the site's (`tree.ts`). The built site's
// caches are compiled by the native compiler of the site's own pinned engine; an engine whose cache
// format moved since cannot read them, and a play of two engines must give each the caches its own
// compiler writes. So every cache the page loads is compiled again by the native compiler of the
// engine played — the program whose implementation hash is that of the engine's sources
// (`nativeCompilerOf`), found in the engine played or in any worktree of this repository — with the
// site's own recipe (`COOKED_SCENES` of `scripts/site-caches.ts`, its arguments made by
// `scripts/native-compiler.ts`, both read on the engine played: `readSiteOnEngine`), from the built
// site's sources, into a folder of the play's own outside the site (`cacheStore`), one per engine
// and compiler hash; a cache whose stamp still matches is served again as it is. The site's
// repository is never written.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { git } from '../../../scripts/git/git-paths.ts'
import { heavyStep } from '../../../scripts/native/heavy-lock.ts'
import { compilerFileName } from '../../../packages/sdk-node/src/compiler/platform.mts'
import { readSiteOnEngine } from '../../dawn/page/sitePage.ts'
import {
  compilerWords,
  nativeCompilerOf,
  type EngineSources,
  type NativeCompiler,
} from './compiler.ts'

/** What a refusal of the play's caches is named. */
const REFUSED = 'SITE_PLAY_CACHES'
/** The site's recipe of its scene caches, and its maker of the compiler's arguments. */
const SITE_CACHES = 'scripts/site-caches.ts'
const SITE_COMPILER = 'scripts/native-compiler.ts'
/** Where the site keeps its downloaded sources, from its root (`downloadPath`). */
const SITE_DOWNLOADS = '.scenes'
/** The native compiler's program, from an engine's root. */
const PROGRAM = join('packages', 'asset-compiler-rust', 'target', 'release')
/** The stamp written beside a compiled cache, last: a cache without it is compiled again. */
const STAMP = 'compiled-with.json'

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

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The scenes of `scenes` whose cache the page `text` loads: its path written whole
 * (`…/long-district/cache/native/…`), or the scene's folder named alone (`'…/coastal-city/'`, a
 * constant the page joins) with the cache's `<cache>/native/` joined to it (`${SCENE}cache/…`,
 * `${HERO}/cache/…`). A folder named only for its sources (`…/long-district/source/…`) loads none.
 */
export function pageScenes(text: string, scenes: Readonly<Record<string, SiteScene>>) {
  return Object.values(scenes).filter((scene) => {
    const cache = servedCache(scene)
    const folder = escaped(dirname(cache))
    const name = escaped(cache.slice(cache.lastIndexOf('/') + 1))
    return (
      text.includes(`${cache}/`) ||
      (new RegExp(`${folder}/?['"\`]`).test(text) && new RegExp(`[}/]${name}/native/`).test(text))
    )
  })
}

/** The folder every play's compiled caches lie in: the main checkout's `.mesure/`, which every
 *  worktree shares, so an engine's caches are compiled once on the machine. */
export function cacheStore(cwd = REPOSITORY_ROOT) {
  const common = git(cwd, 'rev-parse', '--git-common-dir')
  return join(dirname(realpathSync(resolve(cwd, common))), '.mesure', 'site-play-caches')
}

/** Where the caches of the engine at `commit` compiled by `compiler` lie under `store`: one
 *  folder per engine and compiler hash, laid out as the site's root is. */
export const engineStore = (store: string, commit: string | null, compiler: { hash: string }) =>
  join(store, (commit ?? 'uncommitted').slice(0, 12), compiler.hash)

/** The native compiler programs that may be the engine's at `root`: its own build, then those of
 *  every worktree of this repository. */
export function programCandidates(root: string, cwd = REPOSITORY_ROOT) {
  const name = compilerFileName(process.platform)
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
      return stat.isFile() ? [`${path} ${stat.size} ${stat.mtimeMs}`] : []
    })
}

/** The stamp of `scene`'s cache compiled by `compiler` from the sources in `sources`: its recipe
 *  (the output's own options left out), the compiler's hash and the sources' files. */
export const stampOf = (scene: SiteScene, compiler: { hash: string }, sources: string) => {
  const { stdio: _, ...recipe } = scene
  return JSON.stringify({ recipe, compiler: compiler.hash, sources: filesOf(sources) })
}

/** Makes `link` point at `target`, unless it already does. */
function linkTo(target: string, link: string) {
  if (existsSync(link)) return
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(target, link)
}

/** What compiles one cache: the site's `compileFullCache`, or a test's. */
export type CompileCache = (job: Record<string, unknown>) => void

/**
 * The cache of `scene` compiled by `compiler` into `store` (`engineStore`), laid out as the site's
 * root: the scene's folder holds a link to its sources in the built site `built` — the downloads'
 * folder a link to the site's own `SITE_DOWNLOADS` —, and its cache, compiled there with `compile`
 * from nothing unless its stamp (`stampOf`) is the one it would be written with. Returns the
 * cache's folder, and whether it was compiled now.
 */
export function compiledCache(
  scene: SiteScene,
  {
    site,
    built,
    store,
    compiler,
  }: { site: string; built: string; store: string; compiler: NativeCompiler },
  compile: CompileCache,
) {
  const { directory, download, cache = 'cache', ...options } = scene
  const folder = join(store, directory)
  const sources = join(built, dirname(servedCache(scene)), 'source')
  if (download) linkTo(join(site, SITE_DOWNLOADS), join(store, SITE_DOWNLOADS))
  else linkTo(sources, join(folder, 'source'))
  const into = join(folder, cache)
  const stampFile = join(into, STAMP)
  const stamp = stampOf(scene, compiler, download ? join(site, SITE_DOWNLOADS) : sources)
  if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp)
    return { folder: into, compiled: false }
  heavyStep(`site play caches ${servedCache(scene)}`, () => {
    rmSync(into, { recursive: true, force: true })
    compile({ ...options, cwd: folder, cache, executable: compiler.file })
    rmSync(join(into, 'native', '.lock'), { force: true })
    writeFileSync(stampFile, stamp)
  })
  return { folder: into, compiled: true }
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
 * (`sources`, `commit`) by its own native compiler (`nativeCompilerOf` of `programs`, by default
 * `programCandidates`) into
 * `store` (`cacheStore`), from the built site `built` of `site`, with the site's recipe read on
 * that engine. Refused, by name, where the page loads a cache and no native compiler of the engine
 * is built: never the site's caches, which another engine compiled.
 */
export async function pageCaches(
  text: string,
  {
    site,
    built,
    engine,
    commit,
    sources,
    store = cacheStore(),
    programs = programCandidates(engine),
  }: {
    site: string
    built: string
    engine: string
    commit: string | null
    sources: EngineSources
    store?: string
    programs?: readonly { from: string; file: string }[]
  },
): Promise<ServedCache[]> {
  readSiteOnEngine(site, engine, REFUSED)
  const siteModule = async <T>(file: string) =>
    (await import(pathToFileURL(join(site, file)).href)) as T
  const { COOKED_SCENES } = await siteModule<{ COOKED_SCENES: Record<string, SiteScene> }>(
    SITE_CACHES,
  )
  const scenes = pageScenes(text, COOKED_SCENES)
  if (!scenes.length) return []
  const name = compilerFileName(process.platform)
  const compiler = await nativeCompilerOf(name, programs, sources)
  if ('withheld' in compiler)
    throw new Error(`${REFUSED}: the page loads scene caches, and ${compilerWords(compiler)}`)
  const { compileFullCache } = await siteModule<{ compileFullCache: CompileCache }>(SITE_COMPILER)
  const into = engineStore(store, commit, compiler)
  return scenes.map((scene) => {
    const { folder, compiled } = compiledCache(
      scene,
      { site, built, store: into, compiler },
      compileFullCache,
    )
    const path = servedCache(scene)
    const how = compiled ? 'compiled now' : 'compiled before'
    return {
      path,
      folder,
      words: `${path} ${how} by ${compilerWords(compiler)}, in ${relative(store, folder)}`,
    }
  })
}
