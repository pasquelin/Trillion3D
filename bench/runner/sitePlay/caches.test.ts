// The scene caches a play serves with another engine than the site's (`caches.ts`): each compiled
// by the native compiler whose implementation hash is the engine's own, into a folder of that
// engine and hash, never the built site's; served again while its stamp holds; refused where the
// engine has no compiler built. On the site and engines of `caches.fixture.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, readFileSync, readlinkSync, rmSync, symlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { git } from '../../../scripts/git/git-paths.ts'
import { pageCaches } from './caches.ts'
import { linkPlan } from './tree.ts'
import {
  engine,
  fixture,
  hashOf,
  HEAVY_LOCK,
  INPUT,
  JOLT,
  MANIFEST,
  PAGE,
} from './caches.fixture.ts'

test('a cache served for an engine is the one its own compiler wrote, never the site’s', async (t) => {
  const { root, site, built, store } = fixture(t)
  // Both engines' compilers stay built, as two worktrees' are: neither's caches are removed.
  const play = (text: string) => {
    const { sources, programs } = engine(root, text)
    const other = engine(root, text === 'a' ? 'b' : 'a', false).programs
    const candidates = [...programs, ...other]
    return pageCaches(PAGE, { site, built, engine: root, sources, store, programs: candidates })
  }
  const [a] = await play('a')
  const [b] = await play('b')
  for (const [served, text] of [
    [a!, 'a'],
    [b!, 'b'],
  ] as const) {
    assert.equal(served.path, 'assets/examples/district/cache')
    assert.equal(readFileSync(join(served.folder, MANIFEST), 'utf8').trim(), hashOf(text))
    assert.ok(served.folder.startsWith(join(store, hashOf(text))), 'its compiler hash’s')
    assert.match(served.words, /compiled now/)
  }
  const plan = linkPlan(built, ['assets', 'examples'], join(root, 'tree'), [a!])
  assert.deepEqual(plan, [
    { link: join(root, 'tree/assets/examples/district/cache'), target: a!.folder },
    {
      link: join(root, 'tree/assets/examples/district/source'),
      target: join(built, 'assets/examples/district/source'),
    },
    { link: join(root, 'tree/examples'), target: join(built, 'examples') },
  ])
  const [again] = await play('a')
  assert.match(again!.words, /compiled before/, 'a cache whose stamp holds is served again')
  assert.equal(readFileSync(join(a!.folder, MANIFEST), 'utf8').trim(), hashOf('a'))
})

test('a page that loads a cache, with no compiler of its engine built, is refused', async (t) => {
  const { root, site, built, store } = fixture(t)
  const { sources, programs } = engine(root, 'c', false)
  const options = { site, built, engine: root, sources, store, programs }
  await assert.rejects(pageCaches(PAGE, options), /SITE_PLAY_CACHES: .*pnpm run build:native/)
  assert.deepEqual(await pageCaches('no cache here', options), [], 'one that loads none plays')
})

test('a cache of the same compiler and recipe is shared by every engine that has them', async (t) => {
  const { root, site, built, store } = fixture(t)
  const { sources, programs } = engine(root, 'a')
  const options = { site, built, engine: root, sources, store, programs }
  const [first] = await pageCaches(PAGE, options)
  // The same compiler, built in another worktree: an engine of another commit with its hash.
  const other = join(root, 'other-worktree-compiler')
  copyFileSync(programs[0]!.file, other)
  const elsewhere = [{ from: 'another worktree', file: other }]
  const [second] = await pageCaches(PAGE, { ...options, programs: elsewhere })
  assert.equal(second!.folder, first!.folder)
  assert.match(second!.words, /compiled before/)
})

test('a link of the cache’s folder to another place, or to none, is made again', async (t) => {
  const { root, site, built, store } = fixture(t)
  const { sources, programs } = engine(root, 'a')
  const options = { site, built, engine: root, sources, store, programs }
  const [served] = await pageCaches(PAGE, options)
  const link = join(dirname(served!.folder), 'source')
  const target = join(built, 'assets/examples/district/source')
  for (const elsewhere of [join(root, 'nowhere'), join(built, 'examples')]) {
    rmSync(link)
    symlinkSync(elsewhere, link)
    await pageCaches(PAGE, options)
    assert.equal(readlinkSync(link), target, elsewhere)
  }
})

test('a compile leaves the play’s own priority as it was: only its process is lowered', (t) => {
  const { root, site, built, store } = fixture(t)
  git(root, 'init', '-q')
  const { programs } = engine(root, 'a')
  const caches = join(import.meta.dirname, 'caches.ts')
  const code = `import { pageCaches } from ${JSON.stringify(caches)};
import { getPriority } from 'node:os';
const before = getPriority();
const sources = { where: 'the engine a', jolt: ${JSON.stringify(JOLT)},
  read: (paths) => paths.map((path) => (path.endsWith(${JSON.stringify(INPUT)}) ? Buffer.from('a') : null)) };
await pageCaches(${JSON.stringify(PAGE)}, { site: ${JSON.stringify(site)}, built: ${JSON.stringify(built)},
  engine: ${JSON.stringify(root)}, sources, store: ${JSON.stringify(store)}, programs: ${JSON.stringify(programs)} });
console.log(JSON.stringify({ before, after: getPriority() }));`
  const env = { ...process.env }
  delete env.CI
  delete env[HEAVY_LOCK]
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: root,
    env,
    encoding: 'utf8',
  })
  assert.equal(run.status, 0, run.stderr)
  const { before, after } = JSON.parse(run.stdout.trim().split('\n').at(-1)!)
  assert.equal(after, before)
})
