// The scratch page tree's plan (`tree.ts`, `runtime.ts`): every entry of the built site linked but
// its runtime, a built site without its pages refused; the entries of the runtime's pages and of
// the portal read off the site's own builds, an entry under its `.engine/` read in the chosen
// engine, a build whose shape changed refused; its workers, resources and built ones the engine's
// own lists, an engine older than them refused. The builds themselves:
// `runtime.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { linkPlan } from './tree.ts'
import { buildEntries, engineLists } from './runtime.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { WORKERS } from '../../../scripts/build/workers.ts'
import { RESOURCES } from '../../../scripts/build/build-bundle.ts'
import { BUILT_RESOURCES } from '../../../scripts/build/built-resources.ts'

const BUILT = '/site/dist/site'
/** The site's runtime and portal builds, as `runtime.ts` names them in a refusal. */
const RUNTIME_FILE = 'scripts/docs/build-runtime.ts'
const PORTAL_FILE = 'scripts/docs/build-portal.ts'
const TREE = '/engine/.mesure/site-play/now/pages'
const NAMES = ['runtime', 'examples', 'assets', 'css', 'data', 'flags', 'favicon.ico', 'index.html']

test('a scratch tree links every entry of the built site but its runtime, in name order', () => {
  const plan = linkPlan(BUILT, NAMES, TREE)
  const names = ['assets', 'css', 'data', 'examples', 'favicon.ico', 'flags', 'index.html']
  assert.deepEqual(
    plan,
    names.map((name) => ({ link: `${TREE}/${name}`, target: `${BUILT}/${name}` })),
  )
})

test('a built site without its pages or their assets is refused: the site is built first', () => {
  const without = (name: string) => NAMES.filter((one) => one !== name)
  assert.throws(() => linkPlan(BUILT, without('examples'), TREE), /has no examples: build the site/)
  assert.throws(() => linkPlan(BUILT, without('assets'), TREE), /has no assets/)
})

/** The site's runtime build as it reads (`scripts/docs/build-runtime.ts` of the site), its
 *  comments cut. */
const RUNTIME_SOURCE = `const RUNTIME_ENTRIES = {
  engine: 'site/examples/engine.ts',
  kit: 'site/examples/kit/index.ts',
  chase: 'site/examples/chase/index.ts',
  tools: 'site/examples/tools.ts',
  charts: '.engine/bench/kit/charts/index.ts',
}
export async function buildRuntime(root: string, outdir: string) {
  await Promise.all([
    build({ ...COMMON, outdir, entryPoints: RUNTIME_ENTRIES, splitting: true }),
    build({ ...COMMON, outdir, entryPoints: WORKERS.map(sourceOf), entryNames: '[name]' }),
  ])
  for (const resource of [...RESOURCES, ...built])
    await copyFile(sourceOf(resource), resolve(outdir, basename(resource)))
}`

test('the runtime’s pages are the ones the site’s build names, one under its engine read in the chosen engine', () => {
  assert.deepEqual(buildEntries(RUNTIME_SOURCE, '/engine', RUNTIME_FILE), [
    ['engine', 'site/examples/engine.ts'],
    ['kit', 'site/examples/kit/index.ts'],
    ['chase', 'site/examples/chase/index.ts'],
    ['tools', 'site/examples/tools.ts'],
    ['charts', '/engine/bench/kit/charts/index.ts'],
  ])
})

test('a site build that names no page is refused: its shape changed', () => {
  const noPages = RUNTIME_SOURCE.replace(/^\s*\w+: '(?:site|\.engine)\/[^']+',\n/gm, '')
  assert.throws(
    () => buildEntries(noPages, '/engine', RUNTIME_FILE),
    /build-runtime\.ts names no entries: its shape changed/,
  )
})

/** The site's portal build as it reads (`scripts/docs/build-portal.ts` of the site), cut. */
const PORTAL_SOURCE = `export async function buildPortal(root: string, outdir: string) {
  await build({
    absWorkingDir: root,
    entryPoints: { portal: 'site/app/main.tsx' },
    outdir,
    chunkNames: 'portal-[hash]',
  })
}`

test('the portal’s entry is the one the site’s portal build names, written on one line', () => {
  assert.deepEqual(buildEntries(PORTAL_SOURCE, '/engine', PORTAL_FILE), [
    ['portal', 'site/app/main.tsx'],
  ])
})

test('the runtime’s workers and resources are the engine’s own lists, read under its packages', async () => {
  const { workers, resources, built } = await engineLists(REPOSITORY_ROOT)
  const under = (built: string) => join(REPOSITORY_ROOT, 'packages', built.replace(/\.js$/, '.ts'))
  assert.deepEqual(workers, WORKERS.map(under), 'each worker’s source module')
  assert.deepEqual(resources, RESOURCES.map(under))
  assert.deepEqual(built, BUILT_RESOURCES.map(under), 'a built one, held or not (`compiler.ts`)')
  for (const source of [...workers, ...resources]) assert.ok(existsSync(source), source)
})

test('an engine older than the lists is refused, by the list it lacks', async (t) => {
  const old = mkdtempSync(join(tmpdir(), 'site-play-engine-'))
  t.after(() => rmSync(old, { recursive: true, force: true }))
  await assert.rejects(
    engineLists(old),
    /has no WORKERS in scripts\/build\/workers\.ts: it is older than the lists/,
  )
})
