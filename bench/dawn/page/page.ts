// A scene page run by the GPU bench as the browser runs it: its module scripts, its two runtime
// modules (`../runtime/engine.js`, `../runtime/kit.js`) read from the measured checkout's sources,
// its elements made by the bench's document. The bench's own scenes (`bench/kit/scenes/`) and the
// held-out validation pages alike; a site's page reads its site's runtime modules on the measured
// engine (`sitePage.ts`).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { measureOutput } from '../../core/paths.ts'
import { startScript, untilStands } from './pageScript.ts'
import { readSiteOnEngine, siteOf, sitePageFile, siteRuntime } from './sitePage.ts'

/** Where a held-out validation page lies: outside the repository, never tuned against. */
const VALIDATION_DIR = process.env.TRILLION3D_VALIDATION_DIR ?? ''

/** The bench's own scenes in a checkout. */
const SCENES = join('bench', 'kit', 'scenes')

/** The page file a name means: a path, a bench scene's name in `root`, a page's name of the site
 *  `TRILLION3D_SITE` names (`sitePageFile`), or a validation page's prefix (`v06`). */
export function pageFile(name: string, root: string) {
  if (existsSync(name)) return resolve(name)
  const scene = join(root, SCENES, `${name.replace(/\.html$/, '')}.html`)
  if (existsSync(scene)) return scene
  const sitePage = sitePageFile(name)
  if (sitePage) return sitePage
  if (VALIDATION_DIR && existsSync(VALIDATION_DIR)) {
    const held = readdirSync(VALIDATION_DIR).find(
      (file) => file.startsWith(name) && file.endsWith('.html'),
    )
    if (held) return join(VALIDATION_DIR, held)
  }
  throw new Error(
    `BENCH_PAGE: no page ${name} (a bench scene's name, a path, TRILLION3D_SITE or TRILLION3D_VALIDATION_DIR)`,
  )
}

/** What the bench reads from a page: its module scripts, its canvases and other elements. */
export function readPage(file: string) {
  const html = readFileSync(file, 'utf8')
  const scripts = [
    ...html.matchAll(/<script\b[^>]*type=["']module["'][^>]*>([\s\S]*?)<\/script>/g),
  ].map((found) => found[1])
  if (!scripts.length) throw new Error(`BENCH_PAGE: ${basename(file)} has no module script`)
  const canvasIds = [...html.matchAll(/<canvas\b[^>]*\bid=["']([^"']+)["']/g)].map(
    (found) => found[1],
  )
  const elementIds = [
    ...html.matchAll(/<(?!canvas\b)[a-z][a-z0-9-]*\b[^>]*\bid=["']([^"']+)["']/g),
  ].map((found) => found[1])
  return { scripts, canvasIds, elementIds, title: /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '' }
}

/** The address the page is read at: its own file, so what it loads relative to itself is beside
 *  it. `search` carries the page's address switches (`?trillion3dGpuLog=1`). */
export function pageAddress(file: string, search: string) {
  return `${pathToFileURL(file).href}${search}`
}

/** The bench's making of a page's world (`benchWorld.ts`), which the page's engine module imports. */
const BENCH_WORLD = new URL('./benchWorld.ts', import.meta.url).href

/** The page's `../runtime/engine.js`: the checkout's engine, whose `createWorld` makes each world
 *  the page makes as the bench sets it — at the quality `BENCH_QUALITY` and
 *  `BENCH_QUALITY_GROUPS` ask, with the settings `BENCH_WORLD` names (e.g.
 *  `{"reflections":{"reflectionStatistics":true}}`), in the reference mode `BENCH_REFERENCE` asks
 *  (`benchWorld`) — and hands it to the bench, `animation.createMixer` each mixer (`benchMixers`),
 *  and its object API's capture (`benchCapture`). */
const engineModule = (engine: string) => `export * from '${engine}';
import { createWorld as engineWorld, animation as engineAnimation, capture as engineCapture } from '${engine}';
import { benchWorld } from '${BENCH_WORLD}';
globalThis.benchCapture = engineCapture;
export function createWorld(...args) {
  const world = benchWorld(engineWorld, args, process.env);
  (globalThis.benchWorlds ??= []).push(world);
  return world;
}
export const animation = {
  ...engineAnimation,
  createMixer(...args) {
    const mixer = engineAnimation.createMixer(...args);
    (globalThis.benchMixers ??= []).push(mixer);
    return mixer;
  },
};
`

/** A mixer as the parity paths use it: the root it animates and the action of a clip. */
export type BenchMixer = {
  root: { animations?: unknown[] }
  clipAction(clip: unknown): { stop(): { seek(time: number): unknown } }
}

/** The mixers the page made (`engineModule`). */
export const benchMixers = () => (globalThis as { benchMixers?: BenchMixer[] }).benchMixers ?? []

/** The object API's capture of the page's engine, the module its worlds were made by
 *  (`engineModule`): a truth run takes a world's reference image by it. */
export type BenchCapture = {
  buffer(world: object, size: { width: number; height: number }): Promise<{ data: Uint8Array }>
}

/** The capture of the page's engine (`engineModule`), none before a page ran. */
export const benchCapture = () => (globalThis as { benchCapture?: BenchCapture }).benchCapture

/** The scale laws' page, the one that builds their world at run time. */
const LAWS_PAGE = join('bench', 'dawn', 'laws', 'world.html')

/** The modules page `file` imports by a relative path, each the source the bench reads it as: the
 *  engine (`engine`, its module written beside the page's), and the bench's kit and — for the
 *  scale laws' page alone — their world (`../laws/world.ts`), the checkout's; a site's page, every
 *  other runtime module its site builds (`siteRuntime`: its kit, the chase's game…), the site's. */
export function pageModules(root: string, engine: string, file: string): Record<string, string> {
  const site = siteOf(file)
  if (site) {
    const modules: Record<string, string> = { '../runtime/engine.js': engine }
    for (const [name, source] of Object.entries(siteRuntime(site, root)))
      if (name !== 'engine') modules[`../runtime/${name}.js`] = pathToFileURL(source).href
    return modules
  }
  const modules: Record<string, string> = {
    '../runtime/engine.js': engine,
    '../runtime/kit.js': pathToFileURL(join(root, 'bench', 'kit', 'index.ts')).href,
  }
  if (resolve(file).endsWith(LAWS_PAGE))
    modules['./world.js'] = pathToFileURL(join(root, 'bench', 'dawn', 'laws', 'world.ts')).href
  return modules
}

/** Writes the page's scripts as one module whose runtime imports name the checkout's sources, and
 *  imports it: the page runs. Resolves, once its script ended or stands waiting on what its frames
 *  alone bring (`untilStands`), to the worlds it made and the script, which `finishScript` ends;
 *  throws what the script threw before. */
export async function runPage(file: string, root: string, scripts: readonly string[]) {
  const out = measureOutput('bench-gpu', 'pages')
  mkdirSync(out, { recursive: true })
  const engine = join(out, `engine-${process.pid}.mjs`)
  // A site's page makes its worlds by its site's engine module (`site/examples/engine.ts`, which
  // tells its kit of each), itself reading the measured engine.
  const site = siteOf(file)
  if (site) readSiteOnEngine(site, root)
  const source = site
    ? siteRuntime(site, root).engine
    : join(root, 'packages', 'sdk-browser', 'src', 'index.ts')
  writeFileSync(engine, engineModule(pathToFileURL(source).href))
  const runtime = pageModules(root, pathToFileURL(engine).href, file)
  let code = scripts.join('\n;\n')
  for (const [from, to] of Object.entries(runtime))
    code = code.replaceAll(`'${from}'`, `'${to}'`).replaceAll(`"${from}"`, `'${to}'`)
  const left = /from\s+['"](\.{1,2}\/[^'"]+)['"]/.exec(code)
  if (left)
    throw new Error(
      `BENCH_PAGE: ${basename(file)} imports ${left[1]}, which the bench does not map`,
    )
  const module = join(out, `${basename(file, '.html')}-${process.pid}.mjs`)
  writeFileSync(module, code)
  const script = startScript(() => import(pathToFileURL(module).href))
  await untilStands(script)
  if (script.state === 'failed') throw script.error
  const worlds = ((globalThis as { benchWorlds?: World[] }).benchWorlds ?? []) as World[]
  return { worlds, script }
}
