// Page of the content churn proof (`content-churn.gpu.ts`): a lit world — a floor and a box under a
// sun that casts its shadow — is given, round after round, lights of each kind that shines on it
// (points, one casting its shadow, a spot casting its shadow, a rectangle), a sprite, a fog sphere, a
// cube capture and another box of the first's shape and material, each drawn until its image
// settled, then taken all away and drawn again until it settled. The roots each round lets go keep
// their ranks until the session's ranks are compacted (`compactionDue`): the rounds go on until
// `COMPACTIONS` compactions alike passed — as many roots let go held after each (`left`) — and `PAST`
// rounds more. After each round, the collector run, the
// page reads the bytes its device allocated (`gpuAllocatedBytes`), the pipelines it keeps and holds
// (`pipelinesKept`), its modules that hold a material's program (`programModulesLive`), the heap in
// use, and the round's times and compactions (`roundTimer`). `churned(rule)` draws the rounds under
// another compaction rule (`compactionRule`), which it puts back. A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import {
  pipelinesKept,
  programModulesLive,
} from '../../../packages/sdk-browser/src/gpu/core/pipelineCache.ts'
import { sharedGpuDevice } from '../../../packages/sdk-browser/src/gpu/core/sessionHandle.ts'
import { compactionRule } from '../../../packages/sdk-browser/src/placement/growth/grownCutStart.ts'
import { gcOf } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { changed, flatWorld, HELD_LIGHT, settled, type Look } from './appendProof.ts'
import { roundTimer, type RoundTimes } from './contentChurnMeasure.ts'

/** The compactions alike the rounds pass, the rounds drawn past the last, and the rounds at most. */
const COMPACTIONS = 2
const PAST = 4
const ROUNDS_MAX = 160
/** Before and above the box. */
const LOOK: Look = { eye: [0, 3, 5], at: [0, 0, 0] }

/** What a round reads once its content was taken away. */
export type Read = {
  gpu: number
  kept: number
  held: number
  modules: number
  heap: number
} & RoundTimes

/** A compaction rule (`compactionRule`). */
export type Rule = { leftMin: number; perKept: number }

type Metrics = { gpuAllocatedBytes?: number; gpuAllocatedByLabel?: Record<string, number> | null }

/** One round's content: a light of each kind that shines on the box, a sprite, a fog sphere,
 *  a cube capture and another box worn as the first. */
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
  const fog = object.fogSphere()
  fog.position.set(1, 0.5, -1)
  const capture = object.cubeCapture()
  const box = object.mesh(shape, paint)
  box.position.x = 1.4
  return [point, plain, spot, rect, sprite, fog, capture, box]
}

/** `world` lit, its floor and box added and drawn once: its image, and the box's shape and paint. */
async function staged(world: ReturnType<typeof flatWorld>['world']) {
  world.scene.add(light.directional({ intensity: 3, position: [3, 8, 5], castShadow: true }))
  const floor = object.mesh(geometry.plane(8, 8), material.meshStandard({ color: '#808080' }))
  floor.rotation.x = -HALF_PI
  floor.position.y = -0.6
  const shape = geometry.box(0.8, 0.8, 0.8),
    paint = material.meshStandard({ color: '#c08040' })
  world.scene.add(floor, object.mesh(shape, paint))
  return { image: await changed(world, '', LOOK), shape, paint }
}

/** The rounds drawn under `rule` — the engine's own when none —, until `COMPACTIONS` compactions
 *  alike and `PAST` rounds more, `ROUNDS_MAX` at most: each round's reads, and the device's bytes by
 *  label after each round that compacted, then after the last round. */
export async function churned(rule?: Rule) {
  const own = { ...compactionRule }
  if (rule) Object.assign(compactionRule, rule)
  const runtime = keepWorldRuntime()
  const { world, canvas, ready } = flatWorld('#000000', HELD_LIGHT)
  const timer = roundTimer(world, runtime)
  try {
    await ready
    const lit = await staged(world)
    let image = lit.image
    const device = sessionOf(world).gpuDevice!
    const shared = sharedGpuDevice(device)
    const engine = (sessionOf(world) as unknown as { engine: { metrics(): Metrics } }).engine
    const reads: Read[] = [],
      byLabel: Record<string, number>[] = []
    timer.round()
    /** The compactions passed, by the roots let go held after them. */
    const alike = new Map<number, number>()
    let since = 0
    for (let round = 1; round <= ROUNDS_MAX && since < PAST; round++) {
      const given = content(lit.shape, lit.paint)
      for (const node of given) world.scene.add(node)
      image = await settled(world, device, image, LOOK)
      for (const node of given) world.scene.remove(node)
      image = await settled(world, device, image, LOOK)
      const times = timer.round()
      for (let turn = 0; turn < 4; turn++) {
        await new Promise((done) => setTimeout(done, 30))
        gcOf()()
      }
      const metrics = engine.metrics()
      reads.push({
        gpu: metrics.gpuAllocatedBytes ?? 0,
        ...pipelinesKept(shared),
        modules: programModulesLive(shared),
        heap: process.memoryUsage().heapUsed,
        ...times,
      })
      if (times.compactions) byLabel.push({ ...metrics.gpuAllocatedByLabel })
      if (times.compactions) alike.set(times.left, (alike.get(times.left) ?? 0) + 1)
      since = [...alike.values()].some((passed) => passed >= COMPACTIONS) ? since + 1 : 0
    }
    byLabel.push({ ...engine.metrics().gpuAllocatedByLabel })
    return { reads, byLabel, rule: { ...compactionRule } }
  } finally {
    timer.release()
    runtime.release()
    Object.assign(compactionRule, own)
    world.dispose()
    canvas.remove()
  }
}

/** The rules `TRILLION3D_COMPACTION_RULES` names, comma separated — `<leftMin>` (one per root kept)
 *  or `<leftMin>x<perKept>` —, each drawn in a world of its own (`churned`): their rounds by name. */
export async function rules() {
  const named = (process.env.TRILLION3D_COMPACTION_RULES ?? '').split(',').filter(Boolean)
  const drawn: Record<string, Awaited<ReturnType<typeof churned>>> = {}
  for (const name of named) {
    const [leftMin, perKept = '1'] = name.split('x')
    drawn[name] = await churned({ leftMin: Number(leftMin), perKept: Number(perKept) })
  }
  return { drawn }
}
