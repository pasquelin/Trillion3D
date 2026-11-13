// The page tree a play serves (`sitePlay.ts`). The site's own runtime: its built tree
// (`<site>/dist/site`) as it stands, read only. Another engine — a checkout, a commit —: a scratch
// tree under this checkout's `.mesure/site-play/`, every entry of the built site linked (the
// examples and their words, assets, css, data, flags), never copied nor changed, beside a runtime
// built from that engine (`runtime.ts`); removed when the play ends. The site's repository is never
// written, its `.engine` never pointed elsewhere.
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { git } from '../../../scripts/git/git-paths.ts'
import { engineRoot, holdsEngine, type EngineRoot } from '../../dawn/page/engineRoot.ts'
import type { EngineChoice } from './options.ts'
import { buildRuntime } from './runtime.ts'

/** The built site's runtime: the one entry a scratch tree builds instead of linking. */
const RUNTIME = 'runtime'
/** What a page tree cannot go without: the pages, and the assets they load. */
const NEEDED = ['examples', 'assets']

/** The tree the site builds for every consumer (`scripts/docs/site.ts`, `SITE_OUTPUT`). */
const builtSite = (site: string) => join(site, 'dist', 'site')

/**
 * The links of a scratch tree at `tree` over the built site `built` whose entries are `names`:
 * every entry but the runtime, in name order, each a link to the built one. Refused when the built
 * site lacks the pages or their assets (`NEEDED`): the site is built first.
 */
export function linkPlan(built: string, names: readonly string[], tree: string) {
  const missing = NEEDED.filter((name) => !names.includes(name))
  if (missing.length)
    throw new Error(
      `SITE_PLAY_TREE: the built site ${built} has no ${missing.join(', ')}: build the site first`,
    )
  return names
    .filter((name) => name !== RUNTIME)
    .sort()
    .map((name) => ({ link: join(tree, name), target: join(built, name) }))
}

/** The engine a tree runs: whose, read where, its commit and subject (`null` where git cannot
 *  say), and its files changed from that commit. */
export interface EngineIdentity {
  kind: EngineChoice['kind']
  root: string
  commit: string | null
  subject: string | null
  dirty: string[]
}

/** What `git` says in `root`, `null` where it cannot. */
export function gitSays(root: string, ...args: string[]) {
  try {
    return git(root, ...args)
  } catch {
    return null
  }
}

/** The engine the site's own runtime was built from: its `.engine` checkout, as git says it. */
function siteEngine(site: string): EngineIdentity {
  const root = join(site, '.engine')
  const commit = gitSays(root, 'rev-parse', 'HEAD')
  const subject = commit && gitSays(root, 'log', '-1', '--format=%s')
  return { kind: 'site', root, commit, subject, dirty: [] }
}

/** The engine sources of the commit `ref` of this repository, out of git (`git archive`, no
 *  checkout made) into `into`: the packages, the bench's kit the site's kit reads, and the third
 *  parties' notices where the commit has them. */
export function commitEngine(ref: string, into: string): EngineRoot {
  const commit = git(REPOSITORY_ROOT, 'rev-parse', '--verify', `${ref}^{commit}`)
  const tar = `${into}.tar`
  const notices = gitSays(REPOSITORY_ROOT, 'cat-file', '-e', `${commit}:THIRD_PARTY_NOTICES.md`)
  const parts = ['packages', 'bench/kit', ...(notices === null ? [] : ['THIRD_PARTY_NOTICES.md'])]
  // The archive is written beside `into`, in a folder a first play has not made yet.
  mkdirSync(into, { recursive: true })
  git(REPOSITORY_ROOT, 'archive', '--format=tar', `--output=${tar}`, commit, ...parts)
  execFileSync('tar', ['-xf', tar, '-C', into])
  rmSync(tar)
  if (!holdsEngine(into)) throw new Error(`SITE_PLAY_ENGINE: the commit ${commit} holds no engine`)
  const subject = git(REPOSITORY_ROOT, 'log', '-1', '--format=%s', commit)
  return { root: into, commit, subject, dirty: [] }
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
 * (refused dirty unless asked, `engineRoot`) or the commit (`commitEngine`). A tree made half way
 * is removed before the error goes on; `remove` takes off the links first, so nothing past them is
 * ever touched.
 */
export async function pageTree(
  site: string,
  engine: EngineChoice,
  stamp: string,
): Promise<PageTree> {
  const built = builtSite(site)
  if (engine.kind === 'site') return { root: built, engine: siteEngine(site), remove: () => {} }
  const scratch = join(REPOSITORY_ROOT, '.mesure', 'site-play', stamp)
  const tree = join(scratch, 'pages')
  const plan = linkPlan(built, readdirSync(built), tree)
  const remove = () => {
    for (const { link } of plan) if (present(link)) rmSync(link)
    rmSync(scratch, { recursive: true, force: true })
  }
  try {
    const source =
      engine.kind === 'checkout'
        ? engineRoot(engine.dir, engine.dirty)
        : commitEngine(engine.ref, join(scratch, 'engine'))
    mkdirSync(tree, { recursive: true })
    for (const { link, target } of plan) symlinkSync(target, link)
    await buildRuntime(site, source.root, join(tree, RUNTIME))
    return { root: tree, engine: { kind: engine.kind, ...source }, remove }
  } catch (error) {
    remove()
    throw error
  }
}

/** The page `id`'s source in `tree`: what the play reads of its camera (`pageFacts.ts`). */
export const pageSource = (tree: PageTree, id: string) =>
  readFileSync(join(tree.root, 'examples', `${id}.html`), 'utf8')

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
