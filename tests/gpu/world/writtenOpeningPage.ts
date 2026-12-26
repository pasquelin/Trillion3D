// Page of the proof of an opening under writes (`written-opening.gpu.ts`): a small world made in code, one thing of it written
// before every image from its first on. Each opening counts the images drawn before its canvas shows one.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { inTurn } from '../../kit/turns.ts'
import { flatWorld } from './appendProof.ts'

/** What is written before every image. Only the water's clock ages the clusters' records (its surface is blended); the others are
 *  witnesses: nothing, a colour of a material, the place of a mesh, the clock of a material's graph on
 *  an opaque box, the same clock on a water. */
export const WRITES = ['nothing', 'colour', 'place', 'clock', 'water'] as const
export type Write = (typeof WRITES)[number]

export interface Opened {
  write: Write
  shown: boolean
  /** The images drawn once the session was made, the first one shown among them. */
  images: number
  errors: string[]
  failed?: string
}

/** Openings of each write, and the milliseconds one may take once its session is made: programs compile first. */
const TIMES = 10,
  OPENING_MS = 90_000

/** A surface whose graph reads a clock: an opaque one, or a water that absorbs nothing. */
function clocked(water: boolean) {
  const g = material.graph('surface')
  const wave = g.multiply(g.scalarParameter('clock', 0), 0.01)
  g.output('baseColor', g.appendVector(g.appendVector(wave, g.constant(1)), g.constant(1)))
  g.output('roughness', g.add(wave, 0.05))
  if (water) {
    g.output('opacity', g.constant(0))
    g.output('scatteringCoefficients', g.constant(0, 0, 0))
    g.output('absorptionCoefficients', g.constant(0, 0, 0))
    g.output('refraction', g.constant(1.33))
  }
  return { graph: g, surface: material.meshStandard({ graph: g }) }
}

async function open(write: Write, watch: ReturnType<typeof watchDevices>): Promise<Opened> {
  const runtime = keepWorldRuntime()
  const { world, canvas, ready } = flatWorld('#000000', {}, [256, 160])
  let images = 0,
    shown = false
  const told = () => ({ write, shown, images, errors: watch.take().errors })
  try {
    await ready
    world.camera.position.set(0, 0, 6)
    world.camera.lookAt(0, 0, 0)
    const surface = material.meshBasic({ color: '#ffffff' }),
      box = object.mesh(geometry.box(1, 1, 1), surface)
    world.scene.add(box)
    const clock = write === 'clock' || write === 'water' ? clocked(write === 'water') : undefined
    if (clock) {
      const plate = object.mesh(geometry.plane(3, 3), clock.surface)
      plate.position.z = 1
      world.scene.add(plate)
    }
    const until = performance.now() + OPENING_MS
    while (!shown && performance.now() < until) {
      await animationFrame()
      if (write === 'colour') {
        surface.color.setRGB(1, 0.5 + (images % 2) / 4, 1)
        surface.needsUpdate = true
      }
      if (write === 'place') {
        box.position.x = (images % 16) / 16
        box.updateMatrixWorld(true)
      }
      clock?.graph.set('clock', images / 60)
      world.render()
      const run = runtime()?.run
      if (!run) continue
      images++
      shown = !run.initialLoad && !run.imageWithheld && run.frameVerdict !== 'notDrawn'
    }
    return told()
  } catch (error) {
    return { ...told(), failed: String(error) }
  } finally {
    world.dispose()
    canvas.remove()
    runtime.release()
  }
}

/** Every write's openings, one world after another; a write that kept a world closed once is not tried again. */
export async function run() {
  const watch = watchDevices(() => false),
    turns = WRITES.flatMap((write) => Array.from({ length: TIMES }, () => write))
  const closed = new Set<Write>()
  const opened = await inTurn(turns, async (write) => {
    if (closed.has(write)) return []
    const told = await open(write, watch)
    if (!told.shown) closed.add(write)
    return [told]
  })
  return { opened: opened.flat(), late: watch.take().errors }
}
