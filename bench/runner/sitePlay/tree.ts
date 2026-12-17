// The page tree a play serves (`sitePlay.ts`). The site's own runtime: its built tree
// (`<site>/dist/site`) as it stands, read only. Another engine — a checkout, a commit —: a scratch
// tree under this checkout's `.mesure/site-play/`, every entry of the built site linked (the
// examples and their words, assets, css, data, flags), never copied nor changed, beside a runtime
// built from that engine, the site's portal included (`runtime.ts`), and, for a chart, its page
// (`chartPage.ts`); removed when the play ends. The site's repository is never written, its
// `.engine` never pointed elsewhere.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { commitEngine, engineRoot, gitSays } from '../../dawn/page/engineRoot.ts'
import { CHART_FOLDER, type EngineChoice } from './options.ts'
import { buildRuntime, ENGINE_SCRIPTS } from './runtime.ts'
import { buildChartPage } from './chartPage.ts'
import { engineSources, type CompilerAnswer } from './compiler.ts'
import { pageCaches } from './caches.ts'

/** The built site's runtime: the one entry a scratch tree builds instead of linking. */
const RUNTIME = 'runtime'
/** What a page tree cannot go without: the pages, and the assets they load. */
const NEEDED = ['examples', 'assets']

/** The tree the site builds for every consumer (`scripts/docs/site.ts`, `SITE_OUTPUT`). */
const builtSite = (site: string) => join(site, 'dist', 'site')

/** A path of the tree served from a folder of the play's own rather than the built site's: a
 *  scene cache compiled for the engine played (`caches.ts`). */
export interface Overlay {
  path: string
  folder: string
}

/** The entries of the built folder `dir`, none where it has none. */
const entriesOf = (dir: string) => (existsSync(dir) ? readdirSync(dir) : [])

/**
 * The links of a scratch tree at `tree` over the built site `built` whose entries are `names`:
 * every entry but the runtime, in name order, each a link to the built one; a path of `overlays`
 * a link to its own folder instead, never to the built one, the folders above it made in the tree
 * and every other entry of theirs linked to the built one (`list` reads a built folder's entries).
 * Refused when the built site lacks the pages or their assets (`NEEDED`): the site is built first.
 */
export function linkPlan(
  built: string,
  names: readonly string[],
  tree: string,
  overlays: readonly Overlay[] = [],
  list: (dir: string) => readonly string[] = entriesOf,
) {
  const missing = NEEDED.filter((name) => !names.includes(name))
  if (missing.length)
    throw new Error(
      `SITE_PLAY_TREE: the built site ${built} has no ${missing.join(', ')}: build the site first`,
    )
  const plan: { link: string; target: string }[] = []
  const walk = (at: string, entries: readonly string[]) => {
    const inside = overlays.filter(({ path }) => path.startsWith(at))
    const own = inside.map(({ path }) => path.slice(at.length).split('/')[0]!)
    for (const name of [...new Set([...entries, ...own])].sort()) {
      const path = `${at}${name}`
      const overlay = inside.find((one) => one.path === path)
      if (overlay) plan.push({ link: join(tree, path), target: overlay.folder })
      else if (inside.some((one) => one.path.startsWith(`${path}/`)))
        walk(`${path}/`, list(join(built, path)))
      else plan.push({ link: join(tree, path), target: join(built, path) })
    }
  }
  walk(
    '',
    names.filter((name) => name !== RUNTIME),
  )
  return plan
}

/** The engine a tree runs: whose, read where, its commit and subject (`null` where git cannot
 *  say), its files changed from that commit, and what its runtime says of each compiler: where
 *  one served was taken and its implementation hash, or why it serves none (`buildRuntime`;
 *  nothing for the site's own tree). */
export interface EngineIdentity {
  kind: EngineChoice['kind']
  root: string
  commit: string | null
  subject: string | null
  dirty: string[]
  compilers: CompilerAnswer[]
  caches: string[]
}

/** The engine the site's own runtime was built from: its `.engine` checkout, as git says it. */
function siteEngine(site: string): EngineIdentity {
  const root = join(site, '.engine')
  const commit = gitSays(root, 'rev-parse', 'HEAD')
  const subject = commit && gitSays(root, 'log', '-1', '--format=%s')
  return { kind: 'site', root, commit, subject, dirty: [], compilers: [], caches: [] }
}

/** A tree served to the page: its root, the engine it runs, and what removes it. */
interface PageTree {
  root: string
  engine: EngineIdentity
  remove(): void
}

/** Whether `path` is there, as a link or a file (a link to nowhere included). */
function present(path: string) {
  try {
    return Boolean(lstatSync(path))
  } catch {
    return false
  }
}

/**
 * The tree a play of `site` with `engine` serves, named `stamp`: the built site itself for the
 * site's own runtime; else a scratch tree (`linkPlan`) whose runtime is built from the checkout
 * (refused dirty unless asked, `engineRoot`) or the commit (`commitEngine`, with the build's lists
 * the runtime reads, `ENGINE_SCRIPTS`), and, for a `chart`,
 * that engine's chart's page beside (`buildChartPage`, under `CHART_FOLDER`), built first: a chart
 * its index does not list is refused before the runtime's build. A tree made half way is removed
 * before the error goes on; `remove` takes off the links first, so nothing past them is ever
 * touched.
 */
export async function pageTree(
  site: string,
  engine: EngineChoice,
  stamp: string,
  chart: string | null,
  address: string,
): Promise<PageTree> {
  const built = builtSite(site)
  if (engine.kind === 'site') return { root: built, engine: siteEngine(site), remove: () => {} }
  const scratch = join(REPOSITORY_ROOT, '.mesure', 'site-play', stamp)
  const tree = join(scratch, 'pages')
  let plan = linkPlan(built, readdirSync(built), tree)
  const remove = () => {
    for (const { link } of plan) if (present(link)) rmSync(link)
    rmSync(scratch, { recursive: true, force: true })
  }
  try {
    const source =
      engine.kind === 'checkout'
        ? engineRoot(engine.dir, engine.dirty)
        : commitEngine(engine.ref, join(scratch, 'engine'), ENGINE_SCRIPTS)
    if (chart) await buildChartPage(source.root, chart, join(tree, CHART_FOLDER))
    const sources = engineSources(source.root, source.commit)
    const page = readFileSync(join(chart ? tree : built, address), 'utf8')
    const caches = await pageCaches(page, {
      site,
      built,
      engine: source.root,
      commit: source.commit,
      sources,
    })
    plan = linkPlan(built, readdirSync(built), tree, caches)
    mkdirSync(tree, { recursive: true })
    for (const { link, target } of plan) {
      mkdirSync(dirname(link), { recursive: true })
      symlinkSync(target, link)
    }
    const compilers = await buildRuntime(site, source.root, join(tree, RUNTIME), {
      siteRuntime: join(built, RUNTIME),
      sources,
    })
    const words = caches.map(({ words }) => words)
    return {
      root: tree,
      engine: { kind: engine.kind, ...source, compilers, caches: words },
      remove,
    }
  } catch (error) {
    remove()
    throw error
  }
}

/** The source of the page at `address` in `tree` (`pageAddress`): what the play reads of its
 *  camera (`pageFacts.ts`). */
export const pageSource = (tree: PageTree, address: string) =>
  readFileSync(join(tree.root, address), 'utf8')

/** The examples' words in `lang` in `tree`, else English's, as the site's kit reads them. */
export function pageWords(tree: PageTree, lang: string): unknown {
  const words = (code: string) => join(tree.root, 'examples', 'i18n', `${code}.json`)
  for (const candidate of lang === 'en' ? ['en'] : [lang, 'en'])
    try {
      return JSON.parse(readFileSync(words(candidate), 'utf8'))
    } catch {
      // A language the site has no words in reads English's.
    }
  return {}
}
