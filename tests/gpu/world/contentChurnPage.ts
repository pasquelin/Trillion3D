// Page of the content churn proof (`content-churn.gpu.ts`): a lit world — a floor and a box under a
// sun that casts its shadow — is given, `ROUNDS` times, lights of each kind that shines on it (points,
// one casting its shadow, a spot casting its shadow, a rectangle), a sprite, a local fog volume, a
// reflection capture and another box of the first's shape and material, each drawn until its image
// settled, then taken all away and drawn again until it settled. After each round, the collector run,
// the page reads the bytes its device allocated (`gpuAllocatedBytes`), the pipelines it keeps and
// holds (`pipelinesKept`), its modules that hold a material's program (`programModulesLive`) and the
// heap in use. A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { pipelinesSettled } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import {
  pipelinesKept,
  programModulesLive,
} from '../../../packages/sdk-browser/src/gpu/core/pipelineCache.ts'
import { sharedGpuDevice } from '../../../packages/sdk-browser/src/gpu/core/sessionHandle.ts'
import { gcOf } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { changed, flatWorld, type Look, type World } from './appendProof.ts'

/** The rounds of content given and taken away. */
const ROUNDS = 12
/** The rounds that fill what keeps a round's content a while: the classes, pipelines and pages
 *  two censuses keep, the pools grown to the round's peak. */
const WARM = 4
/** Before and above the box. */
const LOOK: Look = { eye: [0, 3, 5], at: [0, 0, 0] }

/** A lit world that holds its image as the shadow proofs' do: its sequences frozen, its exposure
 *  fixed, no occlusion nor reflection gathering over the frames. */
const HELD_LIGHT = {
  freezeTemporalSequences: true,
  exposureMethod: 'manual',
  exposureApplyPhysicalCamera: false,
  ambientOcclusionIntensity: 0,
  reflectionQuality: 'off',
} as Parameters<typeof flatWorld>[1]

/** What a round reads once its content was taken away. */
type Read = { gpu: number; kept: number; held: number; modules: number; heap: number }

/** `world` drawn until the compiles its device was asked landed and its image settled. */
async function settled(world: World, device: GPUDevice, image: string) {
  image = await changed(world, image, LOOK)
  for (let landing = pipelinesSettled(device); landing; landing = pipelinesSettled(device))
    await landing
  return changed(world, image, LOOK)
}

/** One round's content: a light of each kind that shines on the box, a sprite, a local fog volume,
 *  a reflection capture and another box worn as the first. */
function content(
  shape: ReturnType<typeof geometry.box>,
  paint: ReturnType<typeof material.meshStandard>,
) {
  const point = light.point({ intensity: 20, position: [1.5, 1.5, 1], castShadow: true })
  const plain = light.point({ intensity: 10, position: [-1.5, 1, 1] })
  const spot = light.spot({ intensity: 30, position: [0, 3, 2], castShadow: true })
  const rect = light.rectArea({ intensity: 5, position: [0, 2, -1.5] })
  const sprite = object.sprite()
  sprite.position.set(-1.2, 1.2, 0)
  const fog = object.localFogVolume()
  fog.position.set(1, 0.5, -1)
  const capture = object.reflectionCapture()
  const box = object.mesh(shape, paint)
  box.position.x = 1.4
  return [point, plain, spot, rect, sprite, fog, capture, box]
}

/** The reads after each round of content given and taken away. */
export async function churned() {
  const opened = flatWorld('#000000', HELD_LIGHT)
  const { world, canvas } = opened
  await opened.ready
  try {
    world.scene.add(light.directional({ intensity: 3, position: [3, 8, 5], castShadow: true }))
    const floor = object.mesh(geometry.plane(8, 8), material.meshStandard({ color: '#808080' }))
    floor.rotation.x = -HALF_PI
    floor.position.y = -0.6
    const shape = geometry.box(0.8, 0.8, 0.8),
      paint = material.meshStandard({ color: '#c08040' })
    world.scene.add(floor, object.mesh(shape, paint))
    let image = await changed(world, '', LOOK)
    const device = sessionOf(world).gpuDevice!
    const shared = sharedGpuDevice(device)
    const engine = (
      sessionOf(world) as unknown as { engine: { metrics(): { gpuAllocatedBytes?: number } } }
    ).engine
    const reads: Read[] = []
    for (let round = 1; round <= ROUNDS; round++) {
      const given = content(shape, paint)
      for (const node of given) world.scene.add(node)
      image = await settled(world, device, image)
      for (const node of given) world.scene.remove(node)
      image = await settled(world, device, image)
      for (let turn = 0; turn < 4; turn++) {
        await new Promise((done) => setTimeout(done, 30))
        gcOf()()
      }
      reads.push({
        gpu: engine.metrics().gpuAllocatedBytes ?? 0,
        ...pipelinesKept(shared),
        modules: programModulesLive(shared),
        heap: process.memoryUsage().heapUsed,
      })
    }
    return { reads, warm: WARM }
  } finally {
    world.dispose()
    canvas.remove()
  }
}
