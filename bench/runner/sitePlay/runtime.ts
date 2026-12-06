// The examples' runtime built from another engine than the site's own, by the site's contract
// (`<site>/scripts/docs/build-runtime.ts`): one flat folder, the pages' modules bundled and split,
// each worker of the engine standalone beside them under its own name, found by the engine's own
// URL (`besideModule`), and the resources it reads copied flat. What the folder holds beside the
// pages is the chosen engine's own say (`ENGINE_LISTS`, imported from its sources); the pages'
// entries and the plugin of the `.inline.ts` modules are the site's, and `#engine/` — and an entry
// the site reads under its `.engine/` — is resolved in the chosen engine's sources instead of the
// site's `.engine`, which stays as it is. The portal, the site's other build into the same folder,
// is built beside them the same way (its entry read off `scripts/docs/build-portal.ts`, its import
// of the engine left external, `./engine.js`): the home page loads it, and every page is reached
// from there. What a `.inline.ts` module of the site computes at build time under Node reads its
// `#engine/` in the chosen engine too (`readSiteOnEngine`): the charts the gallery lists are its.
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build, type BuildOptions, type Plugin } from 'esbuild'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { readSiteOnEngine } from '../../dawn/page/sitePage.ts'

/** The site's runtime and portal builds, its plugin of the modules computed at build time, and
 *  that of the engine's import its portal leaves external with the loader of its program texts. */
export const SITE_BUILD = 'scripts/docs/build-runtime.ts'
export const SITE_PORTAL = 'scripts/docs/build-portal.ts'
const SITE_INLINE = 'scripts/docs/inline-modules.ts'
const SITE_EXTERNAL = 'scripts/docs/external-engine.ts'
/** Where the site reads its engine: an entry under it is read in the chosen engine. */
const SITE_ENGINE = '.engine/'

/** The engine's lists of what its bundle holds beside a page's module, each the name a file of its
 *  build exports: the workers, built standalone; the resources a page reads beside the bundle; and
 *  those a checkout builds rather than commits, copied where it holds them. */
const ENGINE_LISTS = {
  workers: ['scripts/build/workers.ts', 'WORKERS'],
  resources: ['scripts/build/build-bundle.ts', 'RESOURCES'],
  built: ['scripts/build/built-resources.ts', 'BUILT_RESOURCES'],
} as const

/** The folders of an engine's sources its lists import, beside its packages: what an export of a
 *  commit holds for them (`commitEngine`'s `more`, `tree.ts`). */
export const ENGINE_SCRIPTS = ['scripts/build', 'scripts/git']

/**
 * The modules a build of the site's (`file`, `text` its source) bundles, as it names them —
 * `<name>: 'site/…'`, its pages' own, or `<name>: '.engine/…'`, read in the engine at `engine` —:
 * the site's files export no list of them, so their entries are read by their form, one a line or
 * several on one. Refused where it names none: the site's build changed its shape, and a runtime
 * without its pages serves nothing.
 */
export function buildEntries(text: string, engine: string, file: string) {
  const entries = [...text.matchAll(/\b(\w+): '((?:site|\.engine)\/[^']+)'/g)].map(
    ([, name, path]) =>
      [
        name!,
        path!.startsWith(SITE_ENGINE) ? join(engine, path!.slice(SITE_ENGINE.length)) : path!,
      ] as const,
  )
  if (!entries.length)
    throw new Error(
      `SITE_PLAY_RUNTIME: the site's ${file} names no entries: its shape changed, read it ` +
        'again (bench/runner/sitePlay/runtime.ts)',
    )
  return entries
}

/**
 * The own lists of the engine at `engine` (`ENGINE_LISTS`), imported from its sources: the source
 * of each worker, and of each resource to copy — the built ones where the checkout holds them —,
 * each the path its build names under `dist/` read under its packages (a built module's `.js` its
 * `.ts`); and the names of the built ones it does not hold (`unbuilt`).
 * Refused for an engine older than the lists, or whose file of one exports it no more.
 */
export async function engineLists(engine: string) {
  const read = async ([file, name]: readonly [string, string]) => {
    const path = join(engine, file)
    const list = existsSync(path)
      ? ((await import(pathToFileURL(path).href)) as Record<string, unknown>)[name]
      : undefined
    if (!Array.isArray(list))
      throw new Error(
        `SITE_PLAY_RUNTIME: the engine at ${engine} has no ${name} in ${file}: it is older ` +
          "than the lists of its workers and resources the site's runtime is built from; play a " +
          'later one',
      )
    return list as string[]
  }
  const sourceOf = (built: string) => join(engine, 'packages', built.replace(/\.js$/, '.ts'))
  const [workers, resources, built] = await Promise.all([
    read(ENGINE_LISTS.workers),
    read(ENGINE_LISTS.resources),
    read(ENGINE_LISTS.built),
  ])
  const held: string[] = []
  const unbuilt: string[] = []
  for (const one of built) {
    const source = sourceOf(one)
    if (existsSync(source)) held.push(source)
    else unbuilt.push(basename(one))
  }
  return {
    workers: workers.map(sourceOf),
    resources: [...resources.map(sourceOf), ...held],
    unbuilt,
  }
}

/** How a build says the chosen engine lacks a file the site imports (`engineAt`). */
const LACKS = 'the engine has no '

/** `#engine/<path>` read under `engine`, the checkout chosen, whatever the site's `.engine` holds;
 *  a path it lacks an error of the build's (`LACKS`). */
const engineAt = (engine: string): Plugin => ({
  name: 'site-play-engine',
  setup(bundler) {
    bundler.onResolve({ filter: /^#engine\// }, ({ path }) => {
      const file = join(engine, path.slice('#engine/'.length))
      return existsSync(file) ? { path: file } : { errors: [{ text: `${LACKS}${file}` }] }
    })
  },
})

/** What every build is made with, as the site's: a package the engine's sources import is found
 *  in this checkout's `node_modules` when they have none of their own (a commit's sources, out of
 *  git). */
const COMMON: BuildOptions = {
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  supported: { 'template-literal': false },
  nodePaths: [join(REPOSITORY_ROOT, 'node_modules')],
  logLevel: 'warning',
}

/** A module of the site's, at `file` under `site`. */
const siteModule = async <T>(site: string, file: string) =>
  (await import(pathToFileURL(join(site, file)).href)) as T

/** The entries the site's build `file` names, read in the engine at `engine` (`buildEntries`). */
const siteEntries = (site: string, file: string, engine: string) =>
  Object.fromEntries(buildEntries(readFileSync(join(site, file), 'utf8'), engine, file))

/** The first file the engine at `engine` lacks of those a failed build (`error`) imports. */
function lacking(error: unknown) {
  const { errors } = error as { errors?: { text: string }[] }
  return errors?.find(({ text }) => text.startsWith(LACKS))?.text.slice(LACKS.length)
}

/**
 * The site's portal (`SITE_PORTAL`) built into `outdir` with the engine at `engine`, as the site
 * builds it: `portal.js` and the areas it imports on demand as `portal-*.js` chunks; its import of
 * the engine left external, `./engine.js` beside it (the site's own plugin, first), the rest of
 * `#engine/` read in the chosen engine. Its API reference (`site/content/reference/api.json`,
 * which `usage.inline.ts` reads) is the site's file, generated from the site's own `.engine`, not
 * the chosen one. Refused, by the file it lacks, for an engine older than the portal.
 */
async function buildPortal(site: string, engine: string, outdir: string, inline: Plugin) {
  const { externalEngine, PROGRAM_TEXT } = await siteModule<{
    externalEngine: Plugin
    PROGRAM_TEXT: BuildOptions['loader']
  }>(site, SITE_EXTERNAL)
  const portal = build({
    ...COMMON,
    absWorkingDir: site,
    entryPoints: siteEntries(site, SITE_PORTAL, engine),
    outdir,
    chunkNames: 'portal-[hash]',
    splitting: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [externalEngine, engineAt(engine), inline],
    loader: PROGRAM_TEXT,
  })
  await portal.catch((error: unknown) => {
    const file = lacking(error)
    if (!file) throw error
    throw new Error(
      `SITE_PLAY_RUNTIME: the engine at ${engine} is older than the site's portal: it has no ` +
        `${file}; play a later one`,
      { cause: error },
    )
  })
}

/** The built site's runtime, and why its compiler may not be the chosen engine's (`compiler.ts`),
 *  null where it is. */
interface SiteRuntime {
  dir: string
  compilerDiffers: string | null
}

/** Where a built resource the engine at `engine` lacks (`unbuilt`) is copied from: the built
 *  site's runtime (`site`) where it lies there; refused where its compiler is not the engine's. */
function fromSiteRuntime(engine: string, unbuilt: readonly string[], site: SiteRuntime) {
  const held = unbuilt.filter((name) => existsSync(join(site.dir, name)))
  if (held.length && site.compilerDiffers)
    throw new Error(
      `SITE_PLAY_RUNTIME: the engine at ${engine} holds no ${held.join(', ')} (a local setup ` +
        `builds it), and the built site's is not its: ${site.compilerDiffers}; build it in the ` +
        'engine (pnpm run build:compiler-wasm) or play an engine with the same compiler sources',
    )
  return held
}

/**
 * Builds the examples' runtime into `outdir` as the site builds its own, from the engine sources at
 * `engine`: the pages' modules (`buildEntries`) bundled and split, the engine's workers
 * (`engineLists`) each standalone as `<name>.js` beside them, and the site's portal
 * (`buildPortal`) — three builds into one flat folder —, then its resources and the third parties'
 * notices copied beside; a built resource the engine does not hold (the compiler, which only a
 * local setup builds) is copied from the built site's runtime (`fromSiteRuntime`). Every build
 * ends before a failure goes on: the tree is removed then, with nothing writing in it. Returns
 * the names taken from the built site.
 */
export async function buildRuntime(
  site: string,
  engine: string,
  outdir: string,
  siteRuntime: SiteRuntime,
) {
  const pages = siteEntries(site, SITE_BUILD, engine)
  const [{ workers, resources, unbuilt }, { inlineModules }] = await Promise.all([
    engineLists(engine),
    siteModule<{ inlineModules: Plugin }>(site, SITE_INLINE),
  ])
  const fromSite = fromSiteRuntime(engine, unbuilt, siteRuntime)
  readSiteOnEngine(site, engine)
  const builds = await Promise.allSettled([
    build({
      ...COMMON,
      absWorkingDir: site,
      entryPoints: pages,
      outdir,
      splitting: true,
      plugins: [engineAt(engine), inlineModules],
    }),
    build({ ...COMMON, absWorkingDir: site, entryPoints: workers, outdir, entryNames: '[name]' }),
    buildPortal(site, engine, outdir, inlineModules),
  ])
  const failed = builds.find((one) => one.status === 'rejected')
  if (failed) throw failed.reason
  const copied = [...resources, ...fromSite.map((name) => join(siteRuntime.dir, name))]
  for (const resource of copied) copyFileSync(resource, join(outdir, basename(resource)))
  const notices = join(engine, 'THIRD_PARTY_NOTICES.md')
  if (existsSync(notices)) copyFileSync(notices, join(outdir, basename(notices)))
  return fromSite
}
