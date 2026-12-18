// The stamp a play's cache is served again by (`cacheStamp.ts`), through the caches a play serves
// (`caches.ts`): a change to the compiler's arguments, to a module that makes them or to the scene's
// own download compiles again; another download, or the same engine laid in another folder, does
// not. On the site and engines of `caches.fixture.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageCaches } from './caches.ts'
import type { SiteScene } from './pageScenes.ts'
import { engine, FLAGS_MAKER, fixture, INPUT, JOLT, PAGE, SCENE } from './caches.fixture.ts'

test('a change to the compiler’s arguments, or to a module that makes them, compiles again', async (t) => {
  const { root, site, built, store } = fixture(t, { district: SCENE }, FLAGS_MAKER)
  const { sources, programs } = engine(root, 'a')
  const options = { site, built, engine: root, sources, store, programs }
  const flags = join(root, 'flags.ts')
  writeFileSync(flags, "export const flags = () => ['--one']\n")
  const play = async () => (await pageCaches(PAGE, options))[0]!.words
  assert.match(await play(), /compiled now/)
  assert.match(await play(), /compiled before/)
  writeFileSync(flags, "export const flags = () => ['--two']\n")
  assert.match(await play(), /compiled now/, 'an argument changed')
  writeFileSync(join(site, 'scripts/native-compiler.ts'), `${FLAGS_MAKER}// A word more.\n`)
  assert.match(await play(), /compiled now/, 'its maker changed')
})

test('a downloaded scene’s stamp holds its own file, never the other downloads', async (t) => {
  const heavy: SiteScene = {
    directory: 'site/assets/examples/square',
    source: '../../../../.scenes/square.glb',
    download: { file: 'square.glb', sha256: '0'.repeat(64) },
  }
  const { root, site, built, store } = fixture(t, { square: heavy })
  mkdirSync(join(site, '.scenes'))
  writeFileSync(join(site, '.scenes/square.glb'), 'square')
  writeFileSync(join(site, '.scenes/other.glb'), 'other')
  const { sources, programs } = engine(root, 'a')
  const options = { site, built, engine: root, sources, store, programs }
  const page = "load('../assets/examples/square/cache/native/full/manifest.json')"
  const play = async () => (await pageCaches(page, options))[0]!.words
  assert.match(await play(), /compiled now/)
  writeFileSync(join(site, '.scenes/other.glb'), 'another')
  utimesSync(join(site, '.scenes/other.glb'), new Date(), new Date(Date.now() + 5000))
  assert.match(await play(), /compiled before/, 'another download changed')
  writeFileSync(join(site, '.scenes/square.glb'), 'the square again')
  assert.match(await play(), /compiled now/, 'its own download changed')
})

/** The words of the cache `PAGE` loads, played by a process of its own (a play's own: the site
 *  read on one engine only) on the engine at `engineRoot`, whose compiler is `programs`'. */
function playApart(
  { site, built, store }: { site: string; built: string; store: string },
  engineRoot: string,
  programs: readonly { from: string; file: string }[],
) {
  const caches = join(import.meta.dirname, 'caches.ts')
  const code = `import { pageCaches } from ${JSON.stringify(caches)};
const sources = { where: 'the engine a', jolt: ${JSON.stringify(JOLT)},
  read: (paths) => paths.map((path) => (path.endsWith(${JSON.stringify(INPUT)}) ? Buffer.from('a') : null)) };
const [served] = await pageCaches(${JSON.stringify(PAGE)}, { site: ${JSON.stringify(site)}, built: ${JSON.stringify(built)},
  engine: ${JSON.stringify(engineRoot)}, sources, store: ${JSON.stringify(store)}, programs: ${JSON.stringify(programs)} });
console.log(served.words);`
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8',
  })
  assert.equal(run.status, 0, run.stderr)
  return run.stdout.trim().split('\n').at(-1)!
}

test('the same engine laid in another folder serves the caches compiled before', async (t) => {
  const fixed = fixture(t, { district: SCENE }, FLAGS_MAKER)
  const { programs } = engine(fixed.root, 'a')
  // An engine played from a commit is laid out afresh in a folder of its own at every play.
  const played = ['engine-one', 'engine-two'].map((name) => {
    const dir = join(fixed.root, name)
    mkdirSync(dir)
    writeFileSync(join(dir, 'flags.ts'), "export const flags = () => ['--one']\n")
    return dir
  })
  assert.match(playApart(fixed, played[0]!, programs), /compiled now/)
  assert.match(playApart(fixed, played[1]!, programs), /compiled before/)
})
