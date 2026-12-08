// What the far district's tests share (`far-district.test.ts`, `far-district-compiled.test.ts`):
// a headless world dressed by the chart, the meshes and triangles under a node, and — for the
// district compiled in the page — a compile the page answers with a compiled test scene, the
// district made by code, the compiled one once the scene holds it, and which of them the scene shows.
import type { TestContext } from 'node:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import type { BrowserSource } from '../../../packages/sdk-browser/src/compiler/index.ts'
import { decodingImages } from '../../../packages/sdk-browser/src/scene/host/prepared/decodedImages.fixture.ts'
import { buffer } from '../../../packages/sdk-core/src/world/buffer/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { controls } from '../controls.ts'
import type { ChartEngine } from './chart.ts'
import { freshPanels } from '../controls.fixture.ts'
import { headlessWorld } from './charts.fixture.ts'
import { farDistrict } from './far-district.ts'

/** The families a page imports, vertex lists built by hand among them. */
export const ENGINE: ChartEngine = { geometry, light, material, math, object, buffer }

/** A headless world dressed by the far district with `engine`, its panel declared; `before` told
 *  the world first, before the chart dresses it. */
export async function district(
  t: TestContext,
  engine: ChartEngine = ENGINE,
  before?: (world: Awaited<ReturnType<typeof headlessWorld>>) => void,
) {
  freshPanels(t)
  const world = await headlessWorld(t)
  before?.(world)
  const chart = farDistrict.dress(world, engine)
  controls(farDistrict.controls!, chart.onChange)
  return world
}

/** Every mesh under `node`, itself included. */
export function meshesUnder(node: Object3D): Object3D[] {
  const own = 'geometry' in node && node.geometry ? [node] : []
  return [...own, ...node.children.flatMap((child) => meshesUnder(child as Object3D))]
}

/** The triangles of the meshes under `node`, each mesh counted where it stands. */
export const trianglesUnder = (node: Object3D) =>
  meshesUnder(node).reduce((sum, mesh) => {
    const shape = (mesh as unknown as { geometry: { getIndex(): { count: number } | null } })
      .geometry
    return sum + (shape.getIndex()?.count ?? 0) / 3
  }, 0)

/** A compile the page answers with the compiled folder of the repository's test scene
 *  `skinned-figure` (which the unit run compiles first, `scripts/native/scene-caches.ts`): a model
 *  the world loads from its files as it loads the district's, told the source it was handed. */
export async function figureCompile(t: TestContext, handed: (source: BrowserSource) => void) {
  const root = fileURLToPath(
    new URL('../../../tests/fixtures/scenes/skinned-figure/cache/', import.meta.url),
  )
  const files = new Map<string, Uint8Array>()
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true }))
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name)
      files.set(relative(root, path).split('\\').join('/'), new Uint8Array(await readFile(path)))
    }
  // The images decoded to stand-ins, and a page for the addresses read against it.
  decodingImages(t)
  Object.defineProperty(globalThis, 'location', {
    value: new URL(import.meta.url),
    configurable: true,
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'location'))
  return {
    ...ENGINE,
    prepareInBrowser: (async (source: BrowserSource) => (
      handed(source),
      { files, scope: 'full' }
    )) as unknown as ChartEngine['prepareInBrowser'],
  }
}

export type World = Awaited<ReturnType<typeof headlessWorld>>

/** The district made by code: the scene's child holding the most meshes, read before the swap. */
export const madeByCode = (world: World) =>
  world.scene.children.reduce((most, child) =>
    meshesUnder(child as Object3D).length > meshesUnder(most as Object3D).length ? child : most,
  ) as Object3D

/** The compiled district once the scene holds it, waited for. */
export async function compiledIn(world: World) {
  const loaded = () => world.scene.children.find((child) => child.type === 'LoadedModel')
  for (let wait = 0; wait < 400 && !loaded(); wait++)
    await new Promise((done) => setTimeout(done, 25))
  // The chart's own turn after the load, before any frame.
  await new Promise(setImmediate)
  return loaded() as Object3D
}

/** The districts the scene shows: the one made by code where it stands, the compiled one where it
 *  stands visible. */
export const shown = (world: World, code: Object3D, compiled: Object3D) =>
  [
    code.parent === world.scene && 'made by code',
    compiled.parent === world.scene && compiled.visible && 'compiled',
  ].filter(Boolean)
