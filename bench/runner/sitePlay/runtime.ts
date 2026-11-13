// The examples' runtime built from another engine than the site's own: the site's build
// (`<site>/scripts/docs/build-runtime.ts`) read for its entries and the resources it copies, its own
// plugin for the `.inline.ts` modules, and `#engine/` resolved in the chosen engine's sources instead
// of the site's `.engine`, which stays as it is. The portal, the site's second build into the same
// folder, is left out: an example page opened alone never loads it.
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build, type Plugin } from 'esbuild'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'

/** The site's runtime build, and its plugin of the modules computed at build time. */
const SITE_BUILD = 'scripts/docs/build-runtime.ts'
const SITE_INLINE = 'scripts/docs/inline-modules.ts'
/** Where an engine keeps the browser SDK, its workers and its binary resources. */
const SDK = 'packages/sdk-browser/src'

/**
 * What the site's runtime build (`text`, its source) bundles and copies: the workers it names by
 * `sdk('<path>')` under the engine's browser SDK, the pages' modules (`<name>: 'site/…'`), and the
 * binary resources copied beside them (`'<path>.wasm'`, `'<path>.bin'`). Refused when one of the
 * three is not found: the site's build changed its shape, and a runtime missing a piece would load
 * pages that fail.
 */
export function runtimePlan(text: string) {
  const workers = [...text.matchAll(/^\s*(\w+): sdk\('([^']+)'\),?\s*$/gm)].map(
    ([, name, path]) => [name, path] as const,
  )
  const pages = [...text.matchAll(/^\s*(\w+): '(site\/[^']+)',?\s*$/gm)].map(
    ([, name, path]) => [name, path] as const,
  )
  const resources = [...text.matchAll(/^\s*'([\w/]+\.(?:wasm|bin))',?\s*$/gm)].map(
    ([, path]) => path,
  )
  const found = { workers, pages, resources }
  const none = Object.entries(found).flatMap(([name, list]) => (list.length ? [] : [name]))
  if (none.length)
    throw new Error(
      `SITE_PLAY_RUNTIME: the site's ${SITE_BUILD} names no ${none.join(', ')}: ` +
        'its shape changed, read it again (bench/runner/sitePlay/runtime.ts)',
    )
  return found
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

/**
 * Builds the examples' runtime into `outdir` as the site builds its own (`runtimePlan`: the same
 * entries, bundled, split, minified, for the browser), but from the engine sources at `engine`; a
 * package the engine's sources import is found in this checkout's `node_modules` when they have
 * none of their own (a commit's sources, out of git). The resources and the third parties' notices
 * are copied beside, as the site does.
 */
export async function buildRuntime(site: string, engine: string, outdir: string) {
  const plan = runtimePlan(readFileSync(join(site, SITE_BUILD), 'utf8'))
  const { inlineModules } = (await import(pathToFileURL(join(site, SITE_INLINE)).href)) as {
    inlineModules: Plugin
  }
  const sdk = (path: string) => join(engine, SDK, path)
  await build({
    absWorkingDir: site,
    entryPoints: Object.fromEntries([
      ...plan.workers.map(([name, path]) => [name, sdk(path)] as const),
      ...plan.pages,
    ]),
    outdir,
    bundle: true,
    splitting: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    supported: { 'template-literal': false },
    plugins: [engineAt(engine), inlineModules],
    nodePaths: [join(REPOSITORY_ROOT, 'node_modules')],
    logLevel: 'warning',
  })
  for (const resource of plan.resources)
    copyFileSync(sdk(resource), join(outdir, basename(resource)))
  const notices = join(engine, 'THIRD_PARTY_NOTICES.md')
  if (existsSync(notices)) copyFileSync(notices, join(outdir, basename(notices)))
}
