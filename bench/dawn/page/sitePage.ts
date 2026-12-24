// A page of a site's tree (`<site>/site/examples/<page>.html`) run by the bench as the site serves
// it: its `../runtime/<name>.js` modules — the site's engine module, its kit, the chase's game and
// whatever else its runtime build names (`scripts/docs/build-runtime.ts`, `siteRuntime`) —
// read from the site's sources, as the site's own page tests read them; the engine they import
// (`#engine/<path>`, the site's pinned `.engine/`) the measured checkout's instead, so one engine,
// the one measured, runs the page. The site is the tree holding the page, or `TRILLION3D_SITE`.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Where a site's pages lie under its tree. */
const EXAMPLES = join('site', 'examples')
/** The site's runtime build, which names each runtime module's source (`siteRuntime`). */
const RUNTIME_BUILD = join('scripts', 'docs', 'build-runtime.ts')
/** How the site's sources name the engine: `#engine/<path>`, its pinned checkout `.engine/<path>`. */
const ENGINE_IMPORT = '#engine/'
const ENGINE_DIR = '.engine/'

const isDirectory = (path: string) => existsSync(path) && statSync(path).isDirectory()

/** The site `file` is a page of: `site` (`TRILLION3D_SITE`) where the page lies under its
 *  examples, else the nearest folder above the page whose `site/examples/` holds it; none for a
 *  page of no site. */
export function siteOf(file: string, site = process.env.TRILLION3D_SITE): string | null {
  const page = resolve(file)
  const holds = (root: string) => page.startsWith(join(root, EXAMPLES) + sep)
  if (site && holds(resolve(site))) return resolve(site)
  for (let dir = dirname(page); dir !== dirname(dir); dir = dirname(dir))
    if (isDirectory(join(dir, EXAMPLES)) && holds(dir)) return dir
  return null
}

/** The page `name` of the site `site` (`TRILLION3D_SITE`): `<site>/site/examples/<name>.html`,
 *  none where it has no such page. */
export function sitePageFile(name: string, site = process.env.TRILLION3D_SITE) {
  if (!site) return null
  const file = join(resolve(site), EXAMPLES, `${name.replace(/\.html$/, '')}.html`)
  return existsSync(file) ? file : null
}

/** What a site's build that names its modules in another form is refused with, by what it holds. */
const otherForm = (code: string, build: string, held: string) =>
  new Error(
    `${code}: ${build} ${held}: the site's pages cannot be read, its form is another than the one ` +
      'read here (bench/dawn/page/sitePage.ts)',
  )

/** The modules beside the engine that `text`, the site's runtime build, names (`PAGE_ENTRIES`),
 *  each its name and its source; none where it has no such list. */
function pageEntries(text: string, refuse: (held: string) => Error) {
  const block = /\bPAGE_ENTRIES\s*=\s*\{([\s\S]*?)\n\}/.exec(text)?.[1]
  if (block === undefined) return null
  const entry = /(\w+):\s*['"]([^'"]+)['"]\s*(?:,|$)/g
  const listed = block.replace(/^\s*\/\/.*$/gm, '').trim()
  const other = listed.replace(entry, '').trim()
  if (other) throw refuse(`PAGE_ENTRIES holds what is no \`name: 'source'\`, ${other}`)
  const entries = [...listed.matchAll(entry)].map(([, name, source]) => [name!, source!] as const)
  if (!entries.length) throw refuse('PAGE_ENTRIES holds no module')
  return entries
}

/** The runtime modules `site`'s build makes, by name, each its source file: the engine's
 *  (`ENGINE_ENTRY`) and the pages' (`PAGE_ENTRIES`), a path of the site's tree, or of the engine's
 *  (`.engine/…`), read in `engineRoot`. A build of another form is refused under `code`. */
export function siteRuntime(
  site: string,
  engineRoot: string,
  code = 'BENCH_SITE',
): Record<string, string> {
  const build = join(site, RUNTIME_BUILD)
  const text = existsSync(build) ? readFileSync(build, 'utf8') : ''
  const engine = /\bENGINE_ENTRY\s*=\s*['"]([^'"]+)['"]/.exec(text)?.[1]
  const pages = pageEntries(text, (held) => otherForm(code, build, held))
  if (!engine || !pages) {
    const named = [...text.matchAll(/\bconst (\w+_ENTR(?:Y|IES))\b/g)].map(([, name]) => name)
    const held = named.join(', ') || 'no entries'
    throw otherForm(code, build, `names ${held}, not both ENGINE_ENTRY and PAGE_ENTRIES`)
  }
  const sourceFile = (source: string) =>
    source.startsWith(ENGINE_DIR)
      ? join(engineRoot, source.slice(ENGINE_DIR.length))
      : join(site, source)
  return Object.fromEntries(
    [['engine', engine] as const, ...pages].map(([name, source]) => [name, sourceFile(source)]),
  )
}

/** Where `specifier`, imported by `parentURL`, is read: a `#engine/<path>` of the site `site`'s
 *  sources, `<path>` in the measured engine `engineRoot`; null for any other import. */
export function engineImport(
  specifier: string,
  parentURL: string | undefined,
  site: string,
  engineRoot: string,
) {
  if (!specifier.startsWith(ENGINE_IMPORT) || !parentURL) return null
  if (!parentURL.startsWith(pathToFileURL(site).href + '/')) return null
  return pathToFileURL(join(engineRoot, specifier.slice(ENGINE_IMPORT.length))).href
}

/** The refusal, named `code`, where the site imports `file` of the engine at `engineRoot`, which
 *  lacks it: an engine older than the site. */
export const olderThanSite = (code: string, engineRoot: string, file: string) =>
  `${code}: the engine at ${engineRoot} is older than the site: it has no ${file}; play a later one`

/** The sites whose engine imports this process already reads in an engine. */
const hooked = new Map<string, string>()

/** From now on, the site `site`'s sources import the engine `engineRoot` (`engineImport`), never
 *  the site's own pinned one: a play runs one engine, the measured one. Once per site a process.
 *  An import of a file the engine lacks is refused under `code` (`olderThanSite`). */
export function readSiteOnEngine(site: string, engineRoot: string, code = 'BENCH_SITE') {
  const held = hooked.get(site)
  if (held === engineRoot) return
  if (held)
    throw new Error(`${code}: ${site} is already read on the engine ${held}, not ${engineRoot}`)
  hooked.set(site, engineRoot)
  // A module's address is its real path: a site reached through a link imports from there.
  const real = realpathSync(site)
  registerHooks({
    resolve(specifier, context, next) {
      const url =
        engineImport(specifier, context.parentURL, real, engineRoot) ??
        engineImport(specifier, context.parentURL, site, engineRoot)
      if (!url) return next(specifier, context)
      const file = fileURLToPath(url)
      if (!existsSync(file)) throw new Error(olderThanSite(code, engineRoot, file))
      return { url, shortCircuit: true }
    },
  })
}
