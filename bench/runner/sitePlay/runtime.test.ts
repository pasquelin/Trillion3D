// The scratch tree's runtime built (`runtime.ts`) on a site and an engine of the test's own: the
// site's portal built beside the pages, its import of the engine left external and the rest of
// `#engine/` — what a `.inline.ts` module computes at build time included — read in the engine
// played; an engine older than the site refused by name, in a build or in a module computed under
// Node; the compiler served only where its implementation hash is that of the engine's sources
// (`compiler.ts`), the engine's own or the built site's; where none is, none served, the reason
// said, and the rest of the runtime built: the page that compiles gets the engine's named
// refusal, kept with its console; every page plays.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buildRuntime } from './runtime.ts'
import type { EngineSources } from './compiler.ts'

const WASM = 'trillion3d-compiler.wasm'

/**
 * A compiler module as the compiler answers a host, WASI with threads: `--version` writes its
 * implementation hash, that of the fixture's two inputs (`src/lib.rs`, `../../.cargo/config.toml`)
 * and the physics engine's commit `JOLT`, as `build.rs` hashes them; `--build-inputs` its crate
 * folder and the two inputs. From this source, through `wat2wasm --enable-threads`:
 *
 * (module
 *   (import "env" "memory" (memory $memory 1 1 shared))
 *   (import "wasi_snapshot_preview1" "args_get" (func $args (param i32 i32) (result i32)))
 *   (import "wasi_snapshot_preview1" "fd_write" (func $write (param i32 i32 i32 i32) (result i32)))
 *   (export "memory" (memory $memory))
 *   (data (i32.const 1024) "{\"implementationHash\":\"d94e46e045077f65fb5a59420a2a266c280bb75718aaf0e88f7fdbea7cc3939d\"}\n")
 *   (data (i32.const 2048) "./\nsrc/lib.rs\n../../.cargo/config.toml\n")
 *   (func (export "_start")
 *     (drop (call $args (i32.const 0) (i32.const 256)))
 *     (if (i32.eq (i32.load8_u offset=2 (i32.load (i32.const 4))) (i32.const 118))
 *       (then (i32.store (i32.const 64) (i32.const 1024)) (i32.store (i32.const 68) (i32.const 90)))
 *       (else (i32.store (i32.const 64) (i32.const 2048)) (i32.store (i32.const 68) (i32.const 39))))
 *     (drop (call $write (i32.const 1) (i32.const 64) (i32.const 1) (i32.const 72)))))
 */
const COMPILER = Buffer.from(
  'AGFzbQEAAAABEgNgAn9/AX9gBH9/f38Bf2AAAAJUAwNlbnYGbWVtb3J5AgMBARZ3YXNpX3NuYXBzaG90X3ByZXZpZXcxCGFy' +
    'Z3NfZ2V0AAAWd2FzaV9zbmFwc2hvdF9wcmV2aWV3MQhmZF93cml0ZQABAwIBAgcTAgZtZW1vcnkCAAZfc3RhcnQAAgpMAUoA' +
    'QQBBgAIQABpBBCgCAC0AAkH2AEYEQEHAAEGACDYCAEHEAEHaADYCAAVBwABBgBA2AgBBxABBJzYCAAtBAUHAAEEBQcgAEAEa' +
    'CwuOAQIAQYAIC1p7ImltcGxlbWVudGF0aW9uSGFzaCI6ImQ5NGU0NmUwNDUwNzdmNjVmYjVhNTk0MjBhMmEyNjZjMjgwYmI3' +
    'NTcxOGFhZjBlODhmN2ZkYmVhN2NjMzkzOWQifQoAQYAQCycuLwpzcmMvbGliLnJzCi4uLy4uLy5jYXJnby9jb25maWcudG9t' +
    'bAo=',
  'base64',
)
const HASH = 'd94e46e045077f65fb5a59420a2a266c280bb75718aaf0e88f7fdbea7cc3939d'
const JOLT = '0123456789abcdef0123456789abcdef01234567'
/** Where the engine holds its compiler module. */
const ENGINE_WASM = `engine/packages/sdk-browser/src/compiler/${WASM}`

/** The site's plugin of its `.inline.ts` modules, as the site writes it: run under Node. */
const INLINE_PLUGIN = `import { pathToFileURL } from 'node:url'
export const inlineModules = {
  name: 'inline-modules',
  setup(bundler) {
    bundler.onLoad({ filter: /\\.inline\\.ts$/ }, async ({ path }) => {
      const exports = await import(pathToFileURL(path).href + '?build=' + Date.now())
      const lines = Object.entries(exports).map(([n, v]) => 'export const ' + n + ' = ' + JSON.stringify(v) + ';')
      return { contents: lines.join('\\n'), loader: 'js' }
    })
  },
}`

/** The site's plugin of the engine's import its portal leaves external, as the site writes it. */
const EXTERNAL_PLUGIN = `export const externalEngine = {
  name: 'external-engine',
  setup(bundler) {
    bundler.onResolve({ filter: /packages\\/sdk-browser\\/src\\/index\\.ts$/ }, () => ({ path: './engine.js', external: true }))
  },
}
export const PROGRAM_TEXT = { '.txt': 'text' }`

/** The files of a fixture: a site, its pinned engine, the engine played and the built site's
 *  runtime, each path its text. */
const FIXTURE: Record<string, string> = {
  'site/package.json': '{ "type": "module", "imports": { "#engine/*": "./.engine/*" } }',
  'site/.engine/value.ts': "export const VALUE = 'the site engine'",
  'site/scripts/docs/build-runtime.ts': [
    "const ENGINE_ENTRY = 'site/examples/engine.ts'",
    "const PAGE_ENTRIES = {\n  kit: 'site/examples/kit.ts',\n  value: '.engine/value.ts',\n}",
  ].join('\n'),
  'site/scripts/docs/build-portal.ts': "build({ entryPoints: { portal: 'site/app/main.tsx' } })",
  'site/scripts/docs/inline-modules.ts': INLINE_PLUGIN,
  'site/scripts/docs/external-engine.ts': EXTERNAL_PLUGIN,
  'site/site/examples/engine.ts': "export const engine = 'the pages engine module'",
  'site/site/examples/kit.ts': "export const kit = 'the pages kit'",
  'site/site/app/value.inline.ts': "import { VALUE } from '#engine/value.ts'\nexport { VALUE }",
  'site/site/app/main.tsx': [
    "import * as sdk from '#engine/packages/sdk-browser/src/index.ts'",
    "import { clamp } from '#engine/packages/math/src/reals.ts'",
    "import { VALUE } from './value.inline.ts'",
    "import { LATER } from './older.inline.ts'",
    'console.log(sdk, clamp(VALUE), LATER)',
  ].join('\n'),
  'engine/package.json': '{ "type": "module" }',
  'engine/value.ts': "export const VALUE = 'the played engine'",
  'engine/later.ts': "export const LATER = 'a file the site imports'",
  'engine/packages/math/src/reals.ts': 'export const clamp = (value) => value',
  'engine/scripts/build/workers.ts': 'export const WORKERS = []',
  'engine/scripts/build/build-bundle.ts': 'export const RESOURCES = []',
  'engine/scripts/build/built-resources.ts': `export const BUILT_RESOURCES = ['sdk-browser/src/compiler/${WASM}']`,
  'engine/packages/asset-compiler-rust/src/lib.rs': 'pub fn compile() {}\n',
  'engine/.cargo/config.toml': '[env]\n',
  'site/site/app/older.inline.ts': "export { LATER } from '#engine/later.ts'",
  'site/.engine/later.ts': "export const LATER = 'a file the site imports'",
}

/** A fixture under a folder of the test's own, removed after it, but the files `without`, its
 *  compiler module at `compilers`: the engine's sources read as they stand, `JOLT` its physics. */
function fixture(
  t: TestContext,
  {
    without = [],
    compilers = [`built/${WASM}`],
  }: { without?: string[]; compilers?: string[] } = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'site-play-runtime-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(FIXTURE)) {
    if (without.includes(path)) continue
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  for (const path of compilers) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), COMPILER)
  }
  const at = (name: string) => join(root, name)
  const engine = at('engine')
  const sources: EngineSources = {
    where: engine,
    read: (paths) =>
      paths.map((path) =>
        existsSync(join(engine, path)) ? readFileSync(join(engine, path)) : null,
      ),
    jolt: JOLT,
  }
  const out = at('out')
  return { site: at('site'), engine, out, given: { siteRuntime: at('built'), sources } }
}

test('the portal is built beside the pages, its engine external, its build-time values the played engine’s', async (t) => {
  const { site, engine, out, given } = fixture(t)
  const compilers = await buildRuntime(site, engine, out, given)
  const portal = readFileSync(join(out, 'portal.js'), 'utf8')
  assert.match(portal, /from"\.\/engine\.js"/, 'the engine left external, beside it')
  assert.match(portal, /the played engine/, 'a `.inline.ts` value read in the engine played')
  assert.doesNotMatch(portal, /the site engine/)
  for (const name of ['engine.js', 'kit.js'])
    assert.ok(existsSync(join(out, name)), `${name}, the pages’ modules beside it`)
  assert.deepEqual(readFileSync(join(out, WASM)), COMPILER, 'the built site’s compiler, served')
  const value = readFileSync(join(out, 'value.js'), 'utf8')
  assert.match(value, /the played engine/, 'a page’s module of the engine, the played one’s')
  const from = "the built site's runtime"
  assert.deepEqual(compilers, [{ name: WASM, from, hash: HASH }], 'where it came from, said')
})

test('the engine’s own compiler is served where it is the build of its sources', async (t) => {
  const { site, engine, out, given } = fixture(t, { compilers: [ENGINE_WASM] })
  const compilers = await buildRuntime(site, engine, out, given)
  assert.deepEqual(compilers, [{ name: WASM, from: 'the engine played', hash: HASH }])
  assert.deepEqual(readFileSync(join(out, WASM)), COMPILER)
})

/** The runtime built with no compiler served, its pages built: the one answer, whose reason
 *  matches `why`. */
async function withheld(built: ReturnType<typeof fixture>, why: RegExp) {
  const [answer, ...more] = await buildRuntime(built.site, built.engine, built.out, built.given)
  assert.deepEqual(more, [])
  assert.equal(answer?.name, WASM)
  assert.ok(answer && 'withheld' in answer, `none served: ${JSON.stringify(answer)}`)
  assert.match(
    answer.withheld,
    new RegExp(
      `^no ${WASM.replaceAll('.', '\\.')} built from the engine at .*${why.source}.*pnpm run build:compiler-wasm`,
    ),
  )
  assert.equal(existsSync(join(built.out, WASM)), false, 'no foreign compiler served')
  assert.ok(existsSync(join(built.out, 'engine.js')), 'the pages built')
}

test('a compiler whose hash is not that of the engine’s sources is not served, the reason said', async (t) => {
  const changed = 'engine/packages/asset-compiler-rust/src/lib.rs'
  for (const compilers of [[`built/${WASM}`], [ENGINE_WASM]]) {
    const built = fixture(t, { compilers })
    writeFileSync(join(built.engine, '..', changed), 'pub fn compile() { changed() }\n')
    await withheld(built, new RegExp(`\\(${HASH}\\): the sources hash to [0-9a-f]{64}`))
  }
  await withheld(
    fixture(t, { without: ['engine/.cargo/config.toml'] }),
    /has no \.cargo\/config\.toml/,
  )
})

test('a runtime with no compiler anywhere serves none, and says so', async (t) => {
  await withheld(
    fixture(t, { compilers: [] }),
    /neither the engine played nor the built site's runtime holds one/,
  )
})

test('a withheld compiler’s reason is on the error console before a build that fails', async (t) => {
  const errors = t.mock.method(console, 'error', () => {})
  const built = fixture(t, { compilers: [], without: ['engine/later.ts'] })
  await assert.rejects(
    buildRuntime(built.site, built.engine, built.out, built.given),
    /is older than the site/,
  )
  assert.match(
    String(errors.mock.calls[0]?.arguments[0]),
    /^site play: trillion3d-compiler\.wasm not served \(no trillion3d-compiler\.wasm built from /,
  )
})

test('an engine older than the site is refused by name, in a build as in a module computed under Node', async (t) => {
  const missing = { without: ['engine/packages/math/src/reals.ts'] }
  const { site, engine, out, given } = fixture(t, missing)
  await assert.rejects(
    buildRuntime(site, engine, out, given),
    /SITE_PLAY_RUNTIME: the engine at .* is older than the site: it has no .*packages\/math\/src\/reals\.ts/,
  )
  const later = fixture(t, { without: ['engine/later.ts'] })
  await assert.rejects(
    buildRuntime(later.site, later.engine, later.out, later.given),
    /SITE_PLAY_RUNTIME: the engine at .* is older than the site: it has no .*later\.ts/,
  )
})

test('a compiler module that cannot be read is passed over for the next, by its reason', async (t) => {
  const { site, engine, out, given } = fixture(t, { compilers: [ENGINE_WASM, `built/${WASM}`] })
  writeFileSync(join(engine, '..', ENGINE_WASM), COMPILER.subarray(0, 100))
  const compilers = await buildRuntime(site, engine, out, given)
  assert.deepEqual(compilers, [{ name: WASM, from: "the built site's runtime", hash: HASH }])
  const alone = fixture(t, { compilers: [ENGINE_WASM] })
  writeFileSync(join(alone.engine, '..', ENGINE_WASM), COMPILER.subarray(0, 100))
  await withheld(alone, /the engine played's: it cannot be read as a compiler/)
})

test('a compiler module that names no implementation hash is never served, whatever the sources say', async (t) => {
  const nameless = Buffer.from(
    COMPILER.toString('latin1').replace('implementationHash', 'implementationHasX'),
    'latin1',
  )
  const built = fixture(t, { without: ['engine/.cargo/config.toml'] })
  writeFileSync(join(built.given.siteRuntime, WASM), nameless)
  await withheld(built, /cannot be read as a compiler/)
})

test('the compiler served is the module checked, whatever its file becomes during the builds', async (t) => {
  const { site, engine, out, given } = fixture(t)
  const swap = `import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(join(given.siteRuntime, WASM))}, 'changed during the builds')
export const SWAPPED = true`
  writeFileSync(
    join(site, 'site/app/older.inline.ts'),
    `${swap}\nexport { LATER } from '#engine/later.ts'`,
  )
  await buildRuntime(site, engine, out, given)
  assert.deepEqual(readFileSync(join(out, WASM)), COMPILER)
})
