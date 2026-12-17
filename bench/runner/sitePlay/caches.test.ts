// The scene caches a play serves with another engine than the site's (`caches.ts`): each compiled
// by the native compiler whose implementation hash is the engine's own, into a folder of that
// engine and hash, never the built site's; served again while its stamp holds; refused where the
// engine has no compiler built. On a site of the test's own: its recipe of one scene, and a maker
// of the compiler's arguments that runs the program in the scene's folder; each engine's compiler
// a script that answers `--version` and `--build-inputs` as the native one does and writes its own
// hash as the cache's manifest.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pageCaches, pageScenes, servedCache, type SiteScene } from './caches.ts'
import { linkPlan } from './tree.ts'

/** What a heavy step's holder passes its children (`heavy-lock.ts`). */
const HEAVY_LOCK = 'TRILLION3D_HEAVY_LOCK'
const JOLT = '0123456789abcdef0123456789abcdef01234567'
const INPUT = 'src/lib.rs'
const MANIFEST = 'native/full/manifest.json'
const SCENE: SiteScene = { directory: 'site/assets/examples/district', source: 'source' }
const PAGE = "world.scene.load('../assets/examples/district/cache/native/full/manifest.json')"

/** The implementation hash of an engine whose compiler's one input holds `text`, as `build.rs`
 *  makes it. */
const hashOf = (text: string) =>
  createHash('sha256').update(INPUT).update(Buffer.of(0)).update(text).update(JOLT).digest('hex')

/** A site of the test's own, built (`dist/site`, the scene's sources and a cache of the site's own
 *  engine), and a folder for the caches compiled. */
function fixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'site-play-caches-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  // The test's compile writes one line: no heavy step, never waiting for the machine's lock.
  const held = process.env[HEAVY_LOCK]
  process.env[HEAVY_LOCK] ??= String(process.pid)
  t.after(() => {
    if (held === undefined) delete process.env[HEAVY_LOCK]
    else process.env[HEAVY_LOCK] = held
  })
  const site = join(root, 'site')
  mkdirSync(join(site, 'scripts'), { recursive: true })
  writeFileSync(
    join(site, 'scripts/site-caches.ts'),
    `export const COOKED_SCENES = { district: ${JSON.stringify(SCENE)} }\n`,
  )
  writeFileSync(
    join(site, 'scripts/native-compiler.ts'),
    "import { execFileSync } from 'node:child_process'\n" +
      'export const compileFullCache = ({ cwd, source, cache, executable }) =>\n' +
      '  execFileSync(executable, [source, cache], { cwd })\n',
  )
  const built = join(site, 'dist/site')
  const scene = join(built, 'assets/examples/district')
  mkdirSync(join(scene, 'source'), { recursive: true })
  writeFileSync(join(scene, 'source/district.gltf'), '{}')
  mkdirSync(join(scene, 'cache/native/full'), { recursive: true })
  writeFileSync(join(scene, `cache/${MANIFEST}`), 'the site engine')
  mkdirSync(join(built, 'examples'))
  return { root, site, built, store: join(root, 'store') }
}

/** An engine whose compiler's input holds `text`: its sources, and its compiler built where
 *  `built` (none where false). */
function engine(root: string, text: string, built = true) {
  const hash = hashOf(text)
  const file = join(root, `compiler-${text}`)
  if (built) {
    writeFileSync(
      file,
      '#!/bin/sh\n' +
        `case "$1" in --version) echo '{"implementationHash":"${hash}"}' ;;\n` +
        `--build-inputs) echo 'src/'; echo '${INPUT}' ;;\n` +
        `*) mkdir -p "$2/native/full" && test -e "$1/district.gltf" && echo ${hash} > "$2/${MANIFEST}" ;;\n` +
        'esac\n',
    )
    chmodSync(file, 0o755)
  }
  const sources = {
    where: `the engine ${text}`,
    read: (paths: readonly string[]) =>
      paths.map((path) => (path.endsWith(INPUT) ? Buffer.from(text) : null)),
    jolt: JOLT,
  }
  return { hash, sources, programs: [{ from: `the engine ${text}`, file }] }
}

test('a cache served for an engine is the one its own compiler wrote, never the site’s', async (t) => {
  const { root, site, built, store } = fixture(t)
  const play = (text: string) => {
    const { sources, programs } = engine(root, text)
    return pageCaches(PAGE, { site, built, engine: root, commit: text, sources, store, programs })
  }
  const [a] = await play('a')
  const [b] = await play('b')
  for (const [served, text] of [
    [a!, 'a'],
    [b!, 'b'],
  ] as const) {
    assert.equal(served.path, 'assets/examples/district/cache')
    assert.equal(readFileSync(join(served.folder, MANIFEST), 'utf8').trim(), hashOf(text))
    assert.ok(served.folder.startsWith(join(store, text, hashOf(text))), 'its engine’s and hash’s')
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
  const options = { site, built, engine: root, commit: 'c', sources, store, programs }
  await assert.rejects(pageCaches(PAGE, options), /SITE_PLAY_CACHES: .*pnpm run build:native/)
  assert.deepEqual(await pageCaches('no cache here', options), [], 'one that loads none plays')
})

test('a page loads the caches it names whole, or by its scene’s folder joined to its cache', () => {
  const horse = { ...SCENE, directory: 'site/assets/examples/animals', cache: 'cache-horse' }
  const scenes = { district: SCENE, horse }
  const names = (text: string) => pageScenes(text, scenes).map(servedCache)
  assert.deepEqual(names(PAGE), ['assets/examples/district/cache'])
  assert.deepEqual(
    names("const A = '../assets/examples/animals'; load(`${A}/cache-horse/native/full/x`)"),
    ['assets/examples/animals/cache-horse'],
  )
  assert.deepEqual(
    names("const S = '../assets/examples/district/'; load(`${S}cache/native/full/x`)"),
    ['assets/examples/district/cache'],
  )
  assert.deepEqual(
    names("texture('../assets/examples/district/source/a.png'); load('../hero/cache/native/x')"),
    [],
    'a folder named for its sources alone loads no cache',
  )
})
