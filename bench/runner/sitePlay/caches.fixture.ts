// The site and engines a play's cache tests compile on (`caches.test.ts`, `cacheStamp.test.ts`,
// `cacheStore.test.ts`, `pageScenes.test.ts`): a site of the test's own, its recipe of one scene,
// and a maker of the compiler's arguments that runs the program in the scene's folder; each engine's
// compiler a script that answers `--version` and `--build-inputs` as the native one does and writes
// its own hash as the cache's manifest, from its last two arguments: the source and the cache.
import type { TestContext } from 'node:test'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SiteScene } from './pageScenes.ts'

/** What a heavy step's holder passes its children (`heavy-lock.ts`). */
export const HEAVY_LOCK = 'TRILLION3D_HEAVY_LOCK'
export const JOLT = '0123456789abcdef0123456789abcdef01234567'
export const INPUT = 'src/lib.rs'
export const MANIFEST = 'native/full/manifest.json'
export const SCENE: SiteScene = { directory: 'site/assets/examples/district', source: 'source' }
export const PAGE =
  "world.scene.load('../assets/examples/district/cache/native/full/manifest.json')"
/** The site's maker of the compiler's arguments: it runs the program in the scene's folder. */
const COMPILER =
  "import { execFileSync } from 'node:child_process'\n" +
  'export const compileFullCache = ({ cwd, source, cache, executable }) =>\n' +
  '  execFileSync(executable, [source, cache], { cwd })\n'

/** A maker of the compiler's arguments that reads a module of the engine played (`#engine/…`). */
export const FLAGS_MAKER =
  "import { execFileSync } from 'node:child_process'\n" +
  "import { flags } from '#engine/flags.ts'\n" +
  'export const compileFullCache = ({ cwd, source, cache, executable }) =>\n' +
  '  execFileSync(executable, [...flags(), source, cache], { cwd })\n'

/** The implementation hash of an engine whose compiler's one input holds `text`, as `build.rs`
 *  makes it. */
export const hashOf = (text: string) =>
  createHash('sha256').update(INPUT).update(Buffer.of(0)).update(text).update(JOLT).digest('hex')

/** A site of the test's own, built (`dist/site`, the scene's sources and a cache of the site's own
 *  engine), its recipe `scenes` and its maker of arguments `compiler`, and a folder for the caches
 *  compiled. */
export function fixture(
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
export function engine(root: string, text: string, built = true) {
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
