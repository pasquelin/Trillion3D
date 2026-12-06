// The scratch tree's runtime built (`runtime.ts`) on a site and an engine of the test's own: the
// site's portal built beside the pages, its import of the engine left external and the rest of
// `#engine/` — what a `.inline.ts` module computes at build time included — read in the engine
// played; an engine older than the portal refused by name; a built resource the engine lacks
// copied from the built site's runtime, refused where the two engines' compiler sources differ
// (`compiler.ts`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buildRuntime } from './runtime.ts'
import { compilerDiffers } from './compiler.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { git } from '../../../scripts/git/git-paths.ts'

const WASM = 'trillion3d-compiler.wasm'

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
  'site/scripts/docs/build-runtime.ts': "const E = {\n  engine: 'site/examples/engine.ts',\n}",
  'site/scripts/docs/build-portal.ts': "build({ entryPoints: { portal: 'site/app/main.tsx' } })",
  'site/scripts/docs/inline-modules.ts': INLINE_PLUGIN,
  'site/scripts/docs/external-engine.ts': EXTERNAL_PLUGIN,
  'site/site/examples/engine.ts': "export const engine = 'the pages engine module'",
  'site/site/app/value.inline.ts': "import { VALUE } from '#engine/value.ts'\nexport { VALUE }",
  'site/site/app/main.tsx': [
    "import * as sdk from '#engine/packages/sdk-browser/src/index.ts'",
    "import { clamp } from '#engine/packages/math/src/reals.ts'",
    "import { VALUE } from './value.inline.ts'",
    'console.log(sdk, clamp(VALUE))',
  ].join('\n'),
  'engine/package.json': '{ "type": "module" }',
  'engine/value.ts': "export const VALUE = 'the played engine'",
  'engine/packages/math/src/reals.ts': 'export const clamp = (value) => value',
  'engine/scripts/build/workers.ts': 'export const WORKERS = []',
  'engine/scripts/build/build-bundle.ts': 'export const RESOURCES = []',
  'engine/scripts/build/built-resources.ts': `export const BUILT_RESOURCES = ['sdk-browser/src/compiler/${WASM}']`,
  [`built/${WASM}`]: 'the site’s compiler',
}

/** A fixture under a folder of the test's own, removed after it, but the files `without`. */
function fixture(t: TestContext, without: readonly string[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'site-play-runtime-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(FIXTURE)) {
    if (without.includes(path)) continue
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const at = (name: string) => join(root, name)
  return { site: at('site'), engine: at('engine'), built: at('built'), out: at('out') }
}

test('the portal is built beside the pages, its engine external, its build-time values the played engine’s', async (t) => {
  const { site, engine, built, out } = fixture(t)
  const fromSite = await buildRuntime(site, engine, out, {
    dir: built,
    compilerDiffers: () => null,
  })
  const portal = readFileSync(join(out, 'portal.js'), 'utf8')
  assert.match(portal, /from"\.\/engine\.js"/, 'the engine left external, beside it')
  assert.match(portal, /the played engine/, 'a `.inline.ts` value read in the engine played')
  assert.doesNotMatch(portal, /the site engine/)
  assert.ok(existsSync(join(out, 'engine.js')), 'the pages’ modules beside it')
  assert.equal(readFileSync(join(out, WASM), 'utf8'), 'the site’s compiler')
  assert.deepEqual(fromSite, [WASM], 'what was taken from the built site, said')
})

test('a built resource the engine lacks is refused where its compiler sources differ from the site’s', async (t) => {
  const { site, engine, built, out } = fixture(t)
  const differs = 'packages/asset-compiler-rust differs'
  await assert.rejects(
    buildRuntime(site, engine, out, { dir: built, compilerDiffers: () => differs }),
    /SITE_PLAY_RUNTIME: .*trillion3d-compiler\.wasm.*packages\/asset-compiler-rust differs/,
  )
  assert.equal(existsSync(join(out, WASM)), false)
})

test('an engine older than the site’s portal is refused by name', async (t) => {
  const { site, engine, built, out } = fixture(t, ['engine/packages/math/src/reals.ts'])
  await assert.rejects(
    buildRuntime(site, engine, out, { dir: built, compilerDiffers: () => null }),
    /SITE_PLAY_RUNTIME: the engine at .* is older than the site: it has no .*packages\/math\/src\/reals\.ts/,
  )
})

test('two engines’ compilers are the same where their compiler sources are, else the paths that differ say why', () => {
  const at = (rev: string) => ({ dir: REPOSITORY_ROOT, rev, worktree: false })
  assert.equal(compilerDiffers(at('HEAD'), at('HEAD')), null)
  const changed = git(
    REPOSITORY_ROOT,
    'log',
    '-1',
    '--format=%H',
    '--',
    'packages/asset-compiler-rust',
  )
  assert.match(
    compilerDiffers(at(changed), at(`${changed}^`)) ?? '',
    /packages\/asset-compiler-rust/,
  )
  const nowhere = { dir: tmpdir(), rev: 'HEAD', worktree: true }
  assert.match(compilerDiffers(nowhere, at('HEAD')) ?? '', /git cannot read/)
})
