// A site's page as the bench reads it, no GPU: found by its path or by its name under
// TRILLION3D_SITE, its runtime modules the site's sources its build names, and the engine those
// sources import (`#engine/…`) the measured checkout's, never the site's pinned one.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { pageFile, pageModules } from './page.ts'
import { engineImport, readSiteOnEngine, siteOf, siteRuntime } from './sitePage.ts'

/** The site's runtime build, as the site writes its list. */
const BUILD = `import { build } from 'esbuild'
/** The modules an example page imports, \`../runtime/<name>.js\`. */
const RUNTIME_ENTRIES = {
  // The SDK whole (\`site/examples/engine.ts\`).
  engine: 'site/examples/engine.ts',
  kit: 'site/examples/kit/index.ts',
  // The car chase's game (\`a-coastal-city.html\`).
  chase: 'site/examples/chase/index.ts',
  charts: '.engine/bench/kit/charts/index.ts',
}

const COMMON = { bundle: true }
`

/** The address of the file at `path`. */
const href = (path: string) => pathToFileURL(path).href

/** Writes `files` under a fresh folder, removed after the test; the folder. */
function tree(t: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'bench-site-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

/** A site's tree beside an engine's: its page, its build's list, its pinned engine. */
function sites(t: TestContext) {
  const root = tree(t, {
    'site/scripts/docs/build-runtime.ts': BUILD,
    'site/site/examples/a-chase.html': '<script type="module"></script>',
    'site/site/examples/kit/index.ts': "export { made } from '#engine/packages/probe.ts'\n",
    'site/package.json': JSON.stringify({
      type: 'module',
      imports: { '#engine/*': './.engine/*' },
    }),
    'site/.engine/packages/probe.ts': "export const made = 'the site’s pinned engine'\n",
    'engine/packages/probe.ts': "export const made = 'the measured engine'\n",
    'engine/bench/kit/scenes/a-scene.html': '<script type="module"></script>',
  })
  return { site: join(root, 'site'), engine: join(root, 'engine') }
}

/** `TRILLION3D_SITE` set to `site` for the test. */
function siteEnv(t: TestContext, site: string | undefined) {
  const kept = process.env.TRILLION3D_SITE
  if (site === undefined) delete process.env.TRILLION3D_SITE
  else process.env.TRILLION3D_SITE = site
  t.after(() =>
    kept === undefined ? delete process.env.TRILLION3D_SITE : (process.env.TRILLION3D_SITE = kept),
  )
}

test("a site's page is found by its path, or by its name under TRILLION3D_SITE", (t) => {
  const { site, engine } = sites(t)
  const page = join(site, 'site', 'examples', 'a-chase.html')
  siteEnv(t, undefined)
  assert.equal(siteOf(page), site, 'the tree holding its site/examples/')
  assert.equal(siteOf(join(engine, 'bench', 'kit', 'scenes', 'a-scene.html')), null)
  assert.throws(() => pageFile('a-chase', engine), /BENCH_PAGE: no page a-chase/)
  siteEnv(t, site)
  assert.equal(pageFile('a-chase', engine), page)
  assert.equal(pageFile('a-chase.html', engine), page)
  assert.equal(siteOf(page), site)
  assert.equal(
    pageFile('a-scene', engine),
    join(engine, 'bench', 'kit', 'scenes', 'a-scene.html'),
    "a bench scene's name is the bench's first",
  )
})

test("a site's page reads each runtime module its site builds, the engine's measured", (t) => {
  const { site, engine } = sites(t)
  siteEnv(t, undefined)
  const page = join(site, 'site', 'examples', 'a-chase.html')
  assert.deepEqual(pageModules(engine, 'bench-engine.mjs', page), {
    '../runtime/engine.js': 'bench-engine.mjs',
    '../runtime/kit.js': href(join(site, 'site/examples/kit/index.ts')),
    '../runtime/chase.js': href(join(site, 'site/examples/chase/index.ts')),
    '../runtime/charts.js': href(join(engine, 'bench/kit/charts/index.ts')),
  })
  assert.equal(siteRuntime(site, engine).engine, join(site, 'site/examples/engine.ts'))
  // A bench scene keeps the bench's kit.
  const scene = join(engine, 'bench', 'kit', 'scenes', 'a-scene.html')
  assert.equal(
    pageModules(engine, 'bench-engine.mjs', scene)['../runtime/kit.js'],
    href(join(engine, 'bench/kit/index.ts')),
  )
  writeFileSync(join(site, 'scripts/docs/build-runtime.ts'), 'const RUNTIME_ENTRIES = {\n}\n')
  assert.throws(() => pageModules(engine, 'e', page), /BENCH_SITE: .* names no runtime engine/)
})

test("the site's sources import the measured engine, never the site's pinned one", async (t) => {
  const { site, engine } = sites(t)
  const kit = href(join(site, 'site/examples/kit/index.ts'))
  assert.equal(
    engineImport('#engine/packages/probe.ts', kit, site, engine),
    href(join(engine, 'packages/probe.ts')),
  )
  assert.equal(engineImport('./probe.ts', kit, site, engine), null, 'its own modules its own')
  assert.equal(
    engineImport('#engine/packages/probe.ts', href(join(engine, 'x.ts')), site, engine),
    null,
    'only what the site imports',
  )
  readSiteOnEngine(site, engine)
  readSiteOnEngine(site, engine)
  assert.throws(() => readSiteOnEngine(site, join(engine, 'other')), /already read on the engine/)
  const { made } = (await import(kit)) as { made: string }
  assert.equal(made, 'the measured engine')
})
