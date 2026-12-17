// The scene caches a play serves with another engine than the site's (`caches.ts`): each compiled
// by the native compiler whose implementation hash is the engine's own, into a folder of that
// engine and hash, never the built site's; served again while its stamp holds; refused where the
// engine has no compiler built. On a site of the test's own: its recipe of one scene, and a maker
// of the compiler's arguments that runs the program in the scene's folder; each engine's compiler
// a script that answers `--version` and `--build-inputs` as the native one does and writes its own
// hash as the cache's manifest, from its last two arguments: the source and the cache.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { git } from '../../../scripts/git/git-paths.ts'
import { pageCaches, pageScenes, servedCache, type SiteScene } from './caches.ts'
import { linkPlan } from './tree.ts'

/** What a heavy step's holder passes its children (`heavy-lock.ts`). */
const HEAVY_LOCK = 'TRILLION3D_HEAVY_LOCK'
const JOLT = '0123456789abcdef0123456789abcdef01234567'
const INPUT = 'src/lib.rs'
const MANIFEST = 'native/full/manifest.json'
const SCENE: SiteScene = { directory: 'site/assets/examples/district', source: 'source' }
const PAGE = "world.scene.load('../assets/examples/district/cache/native/full/manifest.json')"
/** The site's maker of the compiler's arguments: it runs the program in the scene's folder. */
const COMPILER =
  "import { execFileSync } from 'node:child_process'\n" +
  'export const compileFullCache = ({ cwd, source, cache, executable }) =>\n' +
  '  execFileSync(executable, [source, cache], { cwd })\n'

/** The implementation hash of an engine whose compiler's one input holds `text`, as `build.rs`
 *  makes it. */
const hashOf = (text: string) =>
  createHash('sha256').update(INPUT).update(Buffer.of(0)).update(text).update(JOLT).digest('hex')

/** A site of the test's own, built (`dist/site`, the scene's sources and a cache of the site's own
 *  engine), its recipe `scenes` and its maker of arguments `compiler`, and a folder for the caches
 *  compiled. */
function fixture(
  t: TestContext,
  scenes: Record<string, SiteScene> = { district: SCENE },
  compiler = COMPILER,
) {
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
    `export const COOKED_SCENES = ${JSON.stringify(scenes)}\n`,
  )
  writeFileSync(join(site, 'scripts/native-compiler.ts'), compiler)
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
        `*) shift $(($# - 2)); mkdir -p "$2/native/full" && { test -e "$1/district.gltf" || test -f "$1"; } && echo ${hash} > "$2/${MANIFEST}" ;;\n` +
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
    names("texture('../assets/examples/district/source/a.png')"),
    [],
    'a folder named for its sources alone loads no cache',
  )
})

test('a page that builds a cache’s path loads every scene its words can name', () => {
  const example = (name: string, cache?: string): SiteScene => ({
    ...SCENE,
    directory: `site/assets/examples/${name}`,
    ...(cache ? { cache } : {}),
  })
  const scenes = {
    tiles: example('terrain-tiles'),
    exact: example('terrain-tiles', 'cache-none'),
    kept: example('kept-triangles'),
    room: example('room'),
    coarse: example('room', 'cache-coarse'),
    fbx: example('interchange-fbx'),
    maya: example('interchange-maya'),
    blend: example('interchange-blend'),
  }
  const names = (text: string) => pageScenes(text, scenes).map(servedCache).sort()
  assert.deepEqual(
    names(
      "const cook = new Map([['exact', ['terrain-tiles/cache-none', 1]]]).get(model);\n" +
        "const [cache] = cook ?? ['kept-triangles/cache'];\n" +
        'load(`../assets/examples/${cache}/native/full/manifest.json`)',
    ),
    ['assets/examples/kept-triangles/cache', 'assets/examples/terrain-tiles/cache-none'],
  )
  assert.deepEqual(
    names(
      "const BAKES = { fine: 'cache', coarse: 'cache-coarse' };\n" +
        'load(`../assets/examples/room/${BAKES[bake]}/native/full/manifest.json`)',
    ),
    ['assets/examples/room/cache', 'assets/examples/room/cache-coarse'],
  )
  assert.deepEqual(
    names(
      "const FILES = ['fbx', 'maya'];\n" +
        'FILES.map((f) => load(`../assets/examples/interchange-${f}/cache/native/full/x`))',
    ),
    ['assets/examples/interchange-fbx/cache', 'assets/examples/interchange-maya/cache'],
  )
})

test('a page that loads a cache no scene of the recipe explains is refused', () => {
  for (const text of [
    "load('../hero/cache/native/x')",
    "load('../assets/examples/' + name + '/cache/native/full/x')",
    'load(`../assets/examples/${name}/native/full/x`)',
  ])
    assert.throws(() => pageScenes(text, { district: SCENE }), /SITE_PLAY_CACHES: .*native/, text)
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

test('a change to the compiler’s arguments, or to a module that makes them, compiles again', async (t) => {
  const maker =
    "import { execFileSync } from 'node:child_process'\n" +
    "import { flags } from '#engine/flags.ts'\n" +
    'export const compileFullCache = ({ cwd, source, cache, executable }) =>\n' +
    '  execFileSync(executable, [...flags(), source, cache], { cwd })\n'
  const { root, site, built, store } = fixture(t, { district: SCENE }, maker)
  const { sources, programs } = engine(root, 'a')
  const options = { site, built, engine: root, sources, store, programs }
  const flags = join(root, 'flags.ts')
  writeFileSync(flags, "export const flags = () => ['--one']\n")
  const play = async () => (await pageCaches(PAGE, options))[0]!.words
  assert.match(await play(), /compiled now/)
  assert.match(await play(), /compiled before/)
  writeFileSync(flags, "export const flags = () => ['--two']\n")
  assert.match(await play(), /compiled now/, 'an argument changed')
  writeFileSync(join(site, 'scripts/native-compiler.ts'), `${maker}// A word more.\n`)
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
  const maker =
    "import { execFileSync } from 'node:child_process'\n" +
    "import { flags } from '#engine/flags.ts'\n" +
    'export const compileFullCache = ({ cwd, source, cache, executable }) =>\n' +
    '  execFileSync(executable, [...flags(), source, cache], { cwd })\n'
  const fixed = fixture(t, { district: SCENE }, maker)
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

test('a new compiler hash removes from the store the hashes no compiler built is of', async (t) => {
  const { root, site, built, store } = fixture(t)
  const { sources, programs } = engine(root, 'a')
  const kept = engine(root, 'b').programs
  const gone = join(store, hashOf('z'))
  const unknown = join(store, 'notes')
  for (const dir of [join(store, hashOf('b')), gone, unknown]) {
    mkdirSync(join(dir, 'site/assets'), { recursive: true })
    writeFileSync(join(dir, 'site/assets/x'), 'x')
  }
  // A link of the store to sources outside it: removed as a link, never followed.
  const outside = join(root, 'outside')
  mkdirSync(outside)
  writeFileSync(join(outside, 'kept'), 'kept')
  symlinkSync(outside, join(gone, 'source'))
  const options = { site, built, engine: root, sources, store, programs: [...kept, ...programs] }
  const [served] = await pageCaches(PAGE, options)
  assert.match(served!.words, /compiled now/)
  assert.ok(!existsSync(gone), 'a hash no compiler is of is removed')
  for (const dir of [join(store, hashOf('a')), join(store, hashOf('b')), unknown])
    assert.ok(existsSync(dir), dir)
  assert.equal(readFileSync(join(outside, 'kept'), 'utf8'), 'kept', 'nothing outside it')
})

test('a compiler that could not be asked its hash leaves every folder of the store', async (t) => {
  const { root, site, built, store } = fixture(t)
  const { sources, programs } = engine(root, 'a')
  const old = join(store, hashOf('z'))
  mkdirSync(join(old, 'site/assets'), { recursive: true })
  // Killed before it answers, as one cut short by a time out is: its hash is unknown, not none.
  const killed = join(root, 'compiler-killed')
  writeFileSync(killed, '#!/bin/sh\nkill -9 $$\n')
  chmodSync(killed, 0o755)
  const options = {
    site,
    built,
    engine: root,
    sources,
    store,
    programs: [...programs, { from: 'a worktree', file: killed }],
  }
  await pageCaches(PAGE, options)
  assert.ok(existsSync(old), 'a folder whose compiler may still be built is kept')
})

test('a play after one cut short still removes the folders of compilers built no more', async (t) => {
  const { root, site, built, store } = fixture(t)
  const { sources, programs } = engine(root, 'a')
  // The served hash's folder is there before the play, as a play cut short leaves it.
  mkdirSync(join(store, hashOf('a')), { recursive: true })
  const old = join(store, hashOf('z'))
  mkdirSync(join(old, 'site/assets'), { recursive: true })
  await pageCaches(PAGE, { site, built, engine: root, sources, store, programs })
  assert.ok(!existsSync(old), 'the folder of a compiler built no more is removed')
})
