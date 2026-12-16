// The world's objects the undersides' tests clear by (`undersideObjects.test.ts` and its siblings): a
// model, a page's mesh, a scene of a world with its foliage module on, images brought level, a model
// refused for good.
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import type { Geometry } from '../../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import { createUndersideObjects } from './undersideObjects.ts'
import { EngineError } from '../../../../../../sdk-core/src/contracts/cache.ts'
import { registerWorld } from '../../../../session/world/session.ts'
import type { WorldParts } from '../../../../session/world/worldParts.ts'
import { foliageDrawnIn } from '../../../foliage/world/engine.ts'

export let rank = 0

/** A unit triangle as a model's surface reads it. */
const unitTriangle = () => ({
  positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1]),
  indices: Uint32Array.from([0, 1, 2]),
})

/** A model standing at x `x`, of one unit triangle, wearing `surface` (opaque by default). */
export function model(x: number, surface = material.meshStandard({})) {
  const source = new Mesh(undefined, surface)
  const node = {
    index: rank++,
    _alive: true,
    visible: true,
    parent: null,
    _worldVersion: 1,
    materials: [],
    matrixWorld: { elements: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]) },
    record: { scene: { source } },
    surface: async () => unitTriangle(),
  }
  return node as unknown as LoadedModel & { _worldVersion: number; visible: boolean }
}

/** The surfaces' reads landed. */
export const landed = () => new Promise((done) => setTimeout(done, 0))

/** `objects`' sets after their surfaces landed: the x of each shape of `auto` and of `clear`. */
export async function setsOf(models: LoadedModel[]) {
  const objects = createUndersideObjects()
  objects.update(models)
  await landed()
  objects.update(models)
  const xs = (set: typeof objects.auto) => set.shapes.map((s) => s.placements[12]).sort()
  return { objects, auto: xs(objects.auto), clear: xs(objects.clear) }
}

/** A page's mesh of `geometry` standing at x `x`, wearing `surface`, its world read. */
export function pageMesh(x: number, shape: Geometry, surface = material.meshStandard({})) {
  const mesh = new Mesh(shape, surface)
  mesh.position.set(x, 0, 0)
  mesh.updateMatrixWorld()
  return mesh
}

/** A model of one unit triangle at x `x` under `scene`, whose surface the foliage module of the
 *  world of settings `settings` reads (refused while it is off), refused also for its first
 *  `failures` asks; `asks` counts them. */
export function modelIn(scene: object, settings: object, x = 0, failures = 0) {
  const node = model(x) as LoadedModel & { asks: number }
  // The world's scene the tests register is a stand-in, no node of its own.
  ;(node as { parent: object | null }).parent = scene
  node.asks = 0
  node.surface = async () => {
    node.asks++
    if (!foliageDrawnIn(settings as never)) throw new Error('MODULE_OFF')
    if (node.asks <= failures) throw new Error('MODEL_SURFACE')
    return unitTriangle() as never
  }
  return node
}

/** A scene of a world, its settings, its foliage module on. */
export function worldScene() {
  const scene = { visible: true, parent: null },
    settings = {}
  const parts = { switches: { settings } } as unknown as WorldParts
  registerWorld(
    { scene },
    { session: () => null, last: () => null, awaitPages: async () => {}, parts },
  )
  return { scene, settings }
}

/** `objects` brought level with `models` for `images` images, the reads landing between them. */
export async function images(
  objects: ReturnType<typeof createUndersideObjects>,
  models: LoadedModel[],
  count: number,
) {
  for (let k = 0; k < count; k++) {
    objects.update(models)
    await landed()
  }
  objects.update(models)
}

/** A model of `modelIn` refused for good at every ask. */
export function refusedIn(scene: object, settings: object) {
  const rock = modelIn(scene, settings)
  rock.surface = async () => {
    rock.asks++
    throw new EngineError('MODEL_SURFACE', 'rock: no cook', { lasting: true })
  }
  return rock
}
