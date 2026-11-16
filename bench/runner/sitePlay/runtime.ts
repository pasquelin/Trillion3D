// The examples' runtime built from another engine than the site's own, by the site's contract
// (`<site>/scripts/docs/build-runtime.ts`): one flat folder, the pages' modules bundled and split,
// each worker of the engine standalone beside them under its own name, found by the engine's own
// URL (`besideModule`), and the resources it reads copied flat. What the folder holds beside the
// pages is the chosen engine's own say (`ENGINE_LISTS`, imported from its sources); the pages'
// entries and the plugin of the `.inline.ts` modules are the site's, and `#engine/` — and an entry
// the site reads under its `.engine/` — is resolved in the chosen engine's sources instead of the
// site's `.engine`, which stays as it is. The portal, the site's other build into the same folder,
// is left out: an example page opened alone never loads it.
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build, type BuildOptions, type Plugin } from 'esbuild'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'

/** The site's runtime build, and its plugin of the modules computed at build time. */
const SITE_BUILD = 'scripts/docs/build-runtime.ts'
const SITE_INLINE = 'scripts/docs/inline-modules.ts'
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
 * The modules an example page imports, as the site's runtime build (`text`, its source) names them
 * — `<name>: 'site/…'`, its pages' own, or `<name>: '.engine/…'`, read in the engine at `engine` —:
 * the site's file exports no list of them, so its entries are read by their form. Refused where it
 * names none: the site's build changed its shape, and a runtime without its pages serves nothing.
 */
export function runtimePages(text: string, engine: string) {
  const pages = [...text.matchAll(/^\s*(\w+): '((?:site|\.engine)\/[^']+)',?\s*$/gm)].map(
    ([, name, path]) =>
      [
        name!,
        path!.startsWith(SITE_ENGINE) ? join(engine, path!.slice(SITE_ENGINE.length)) : path!,
      ] as const,
  )
  if (!pages.length)
    throw new Error(
      `SITE_PLAY_RUNTIME: the site's ${SITE_BUILD} names no pages: its shape changed, read it ` +
        'again (bench/runner/sitePlay/runtime.ts)',
    )
  return pages
}

/**
 * The own lists of the engine at `engine` (`ENGINE_LISTS`), imported from its sources: the source
 * of each worker, and of each resource to copy — the built ones where the checkout holds them —,
 * each the path its build names under `dist/` read under its packages (a built module's `.js` its
 * `.ts`).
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
  const held = built.map(sourceOf).filter((source) => existsSync(source))
  return { workers: workers.map(sourceOf), resources: [...resources.map(sourceOf), ...held] }
}

/** `#engine/<path>` read under `engine`, the checkout chosen, whatever the site's `.engine` holds. */
const engineAt = (engine: string): Plugin => ({
  name: 'site-play-engine',
  setup(bundler) {
    bundler.onResolve({ filter: /^#engine\// }, ({ path }) => ({
      path: join(engine, path.slice('#engine/'.length)),
    }))
  },
})

/** What both builds are made with, as the site's: a package the engine's sources import is found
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

/**
 * Builds the examples' runtime into `outdir` as the site builds its own, from the engine sources at
 * `engine`: the pages' modules (`runtimePages`) bundled and split, the engine's workers
 * (`engineLists`) each standalone as `<name>.js` beside them — two builds into one flat folder —,
 * then its resources and the third parties' notices copied beside.
 */
export async function buildRuntime(site: string, engine: string, outdir: string) {
  const pages = runtimePages(readFileSync(join(site, SITE_BUILD), 'utf8'), engine)
  const { workers, resources } = await engineLists(engine)
  const { inlineModules } = (await import(pathToFileURL(join(site, SITE_INLINE)).href)) as {
    inlineModules: Plugin
  }
  await Promise.all([
    build({
      ...COMMON,
      absWorkingDir: site,
      entryPoints: Object.fromEntries(pages),
      outdir,
      splitting: true,
      plugins: [engineAt(engine), inlineModules],
    }),
    build({ ...COMMON, absWorkingDir: site, entryPoints: workers, outdir, entryNames: '[name]' }),
  ])
  for (const resource of resources) copyFileSync(resource, join(outdir, basename(resource)))
  const notices = join(engine, 'THIRD_PARTY_NOTICES.md')
  if (existsSync(notices)) copyFileSync(notices, join(outdir, basename(notices)))
}
