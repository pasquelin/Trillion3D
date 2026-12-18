// What the terrain module's tests share (`terrainModule*.test.ts`): a world of its own modules,
// a terrain's options and writes, what a terrain built, the families' loads counted and a saved
// scene of one terrain; and the world stand-in the views' and the sources' tests hook a terrain to
// (`hookedWorld`). A fixture: no test of its own.
import type { TestContext } from 'node:test'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { PhysicsHeightField } from '../../../../sdk-core/src/physics/body/engine.ts'
import { families } from '../../session/host/families.ts'
import { Scene } from '../../session/world/scene.ts'
import { registerWorld } from '../../session/world/session.ts'
import { worldSwitches } from '../../session/world/switches.ts'
import type { World } from '../../session/world/world.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { hills } from './terrain.fixture.ts'
import { stateOf, type Terrain } from './terrain.ts'
import { createTerrain } from './terrainCode.ts'

/** A world of its own modules over a scene of its own, its camera 3 m above `(8, 8)`, registered
 *  with the parts its terrains read (`worldPartsOf`); `frame` runs its frame steps, `steps` holds
 *  them. */
export function moduleWorld() {
  const camera = new Camera('perspective', { fov: 50 })
  camera.position.set(8, 3, 8)
  const steps = new Set<() => void>()
  const scene = new Scene()
  const modules = createWorldModules({ canvas: {} as never, changed() {} })
  const world = {
    camera,
    canvas: { width: 800, height: 600, clientWidth: 800, clientHeight: 600 },
    pixelError: 1,
    scene,
    modules: modules.page,
    invalidate() {},
    beforeFrame: (step: () => void) => (steps.add(step), () => void steps.delete(step)),
  } as unknown as World
  const switches = worldSwitches({}, () => ({ explorer: null, invalidate() {} }), { last: null })
  const parts = {
    modules,
    switches,
    partition: { sources: [] },
    runtime: { modelDrawn: () => true },
    diagnostic: { notices: { say() {} } },
  } as never
  const access = { session: () => null, last: () => null, awaitPages: async () => {}, parts }
  registerWorld(world, access)
  const frame = (times = 1) => {
    for (let k = 0; k < times; k++) for (const step of [...steps]) step()
  }
  return { world, scene, modules, steps, frame }
}

/** A world stand-in seen by `main` over an 800 × 600 canvas and a scene of its own, registered with
 *  `access` over no session, no frame drawn and no view beside the main one; `frame` runs its frame
 *  hooks as the world does before each frame. */
export function hookedWorld(main: Camera, access: Partial<Parameters<typeof registerWorld>[1]>) {
  const hooks: ((info: { delta: number; time: number }) => void)[] = []
  const canvas = { width: 800, height: 600, clientWidth: 800, clientHeight: 600 }
  const world = {
    camera: main,
    canvas,
    pixelError: 16,
    scene: new Group(),
    beforeFrame: (hook: (typeof hooks)[number]) => (hooks.push(hook), () => {}),
    invalidate() {},
  }
  registerWorld(world, {
    session: () => null,
    last: () => null,
    awaitPages: async () => {},
    views: () => [],
    mainRect: () => undefined,
    ...access,
  })
  const frame = () => hooks.forEach((hook) => hook({ delta: 0, time: 0 }))
  return { world: world as unknown as World, canvas, frame }
}

/** A terrain of 2 × 2 components of 16 quads, its hills painted with one layer, half a metre a
 *  quad, solid. */
export const OPTIONS = {
  components: [2, 2] as [number, number],
  grain: 16,
  quad: 0.5,
  heights: Float32Array.from({ length: 33 * 33 }, (_, k) => hills(k % 33, Math.floor(k / 33))),
  layers: [{ name: 'grass' }],
}

/** Writes into `land` a hole, raised samples and its layer painted everywhere. */
export function written(land: Terrain) {
  land.writeHoles({ x: 3, z: 4, width: 2, depth: 1 }, [1, 1])
  land.writeHeights({ x: 10, z: 10, width: 3, depth: 1 }, [2, 2.5, 2])
  land.writeWeights(0, { x: 0, z: 0, width: 33, depth: 33 }, new Array(33 * 33).fill(1))
}

/** What `land` built: each held component's level, the positions of the level it wears, and its
 *  collider's height field; `null` where none is held. */
export const built = (land: Terrain) =>
  stateOf(land).held.map((held) =>
    held
      ? {
          level: held.level,
          positions: Array.from(held.kept[held.level]!.lists.positions),
          collider: structuredClone((held.collider as Mesh).physics!.shape as PhysicsHeightField),
        }
      : null,
  )

/** Counts every call of the terrain's and the grass' family loads, each still made. */
export const familyLoads = (t: TestContext) => ({
  terrain: t.mock.method(families.terrain, 'load'),
  grass: t.mock.method(families.terrainGrass, 'load'),
})

/** A saved scene of one terrain of `OPTIONS` and a group named `model` after it, its own world
 *  let go. */
export function savedLand() {
  const source = moduleWorld()
  const land = createTerrain(source.world, OPTIONS)
  const model = new Group()
  model.name = 'model'
  source.scene.add(model)
  const saved = JSON.parse(JSON.stringify(source.scene.toJSON()))
  land.dispose()
  return saved
}
