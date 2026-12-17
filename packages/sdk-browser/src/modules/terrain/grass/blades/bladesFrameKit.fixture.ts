// What the blades' image tests share (`bladesFrame.test.ts` and its siblings): the world's wind written as
// a setting is, and a model standing over the hills.
import { settingsWritten } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { encodeBlades } from './bladesFrame.ts'
import { localHeight } from '../../ground.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'

/** The session's wind speed written, as its writers write a setting (`settingsWritten`). */
export function windSpeed(rt: WebgpuPagesRuntime, speed: number) {
  ;(rt.context as { windSpeed: number }).windSpeed = speed
  settingsWritten(rt.context)
}

/** A model of the world standing over the hills at `(x, z)`, a fixed opaque slab a metre wide,
 *  10 cm over the ground: what clears the blades under it in auto. */
function slab(x: number, z: number, y: number) {
  const source = new Mesh(undefined, material.meshStandard({}))
  return {
    index: 0,
    _alive: true,
    visible: true,
    parent: null,
    _worldVersion: 1,
    materials: [],
    matrixWorld: { elements: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]) },
    record: { scene: { source } },
    surface: async () => ({
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1]),
      indices: Uint32Array.from([0, 1, 2, 1, 3, 2]),
    }),
  } as unknown as LoadedModel
}

/** The blades of a world over the hills (`grassOn`), a slab standing among its models at (24, 26). */
export function slabbedGrass() {
  const grass = grassOn()
  const models = [slab(24, 26, localHeight(grass.entry.samples, 24, 26) + 0.1)]
  grass.store.models = () => models
  return grass
}

/** A session of the blades with a slab among the world's models, its surface landed and two images
 *  drawn: the second one the slab clears under. */
export async function slabSession() {
  const { store, entry } = slabbedGrass()
  const kit = session(store)
  const cam = await drawnTwice(kit)
  return { ...kit, store, entry, cam }
}

/** `kit`'s view drawn from the slab's camera once its programs are ready, then again a sixtieth of
 *  a second later, the undersides' objects read between: the camera. */
export async function drawnTwice(kit: ReturnType<typeof session>) {
  await ready(kit.device)
  const cam = camera()
  encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  await new Promise((done) => setTimeout(done, 0))
  kit.clock[0] += 1 / 60
  nextImage(kit.rt)
  encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  return cam
}
