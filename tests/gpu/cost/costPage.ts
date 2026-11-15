// The page of the cost-per-image proof (#1598): the cube chart (`bench/kit/charts/cube.ts`) in fresh
// worlds on Dawn of one size, each read for a few frames by what each pass dispatched and drew
// (`passWork.ts`), the most of each kind of work over those frames:
// - `one`: one cube turning, framed as the chart frames it;
// - `many`: `MANY` cubes turning, framed whole;
// - `rest`: one cube stood still (the chart's pause), the world drawn until the engine holds its
//   image, then drawn on as a still view is drawn for a reader of its times (`drawStill`);
// - `empty`: one cube turning out of a view of nothing — the camera looks up past the room, which
//   has no ceiling and draws no sky —, drawn as a still view is.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { FakeCanvas } from '../../../bench/dawn/page/canvas.ts'
import { cube } from '../../../bench/kit/charts/cube.ts'
import type { ChartEngine } from '../../../bench/kit/charts/chart.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { held } from '../frame/referenceWorld.ts'
import { SIZE } from '../ghost/ghostWorld.ts'
import { watchWork, type Work, type WorkWatch } from './passWork.ts'

/** The cubes of the many world: twenty rows of twenty. */
export const MANY = 400
/** The frames a turning world draws before it is read: its programs compiled, its pages resident,
 *  its histories begun. */
const WARM = 30
/** The frames read in each world. */
const READ = 8
/** A frame's step on the world's clock. */
const STEP_MS = 1000 / 60
/** How far above the eye the empty view looks: straight up, a hair toward the room's back. */
const UP = 100

/** The worlds read. */
export const STATES = ['one', 'many', 'rest', 'empty'] as const
export type State = (typeof STATES)[number]

/** What the page answers: each world's work, whether the still one held before it was drawn on,
 *  and the errors its worlds raised. */
export interface CostReading {
  works: Record<State, Work[]>
  held: boolean
  errors: string[]
}

const ENGINE: ChartEngine = { geometry, light, material, math, object }

type CubeWorld = ReturnType<typeof createWorld>

/** One frame of `world`, drawn once its programs are compiled, its work landed. */
async function frameOf(world: CubeWorld) {
  await compiledFrame(sessionOf(world).gpuDevice)
  world.render()
  await sessionOf(world).engine.flush({ image: false })
}

/** A world of `count` cubes on a canvas of `SIZE`, standing where `still`, its camera looking up
 *  where `empty`; no frame drawn. */
async function openCubes(count: number, still: boolean, empty: boolean) {
  const canvas = new FakeCanvas(document, SIZE, 1) as unknown as HTMLCanvasElement
  document.body.append(canvas)
  const world = createWorld(canvas, { interactive: false, pixelRatio: 1, fixedTimeStep: STEP_MS })
  const close = () => (world.dispose(), canvas.remove())
  try {
    await world.ready
    cube.dress(world, ENGINE).onChange({ count, pause: still })
    if (empty) {
      const { x, y, z } = world.camera.position
      world.camera.lookAt(x, y + UP, z - 1)
      world.camera.updateMatrixWorld(true)
    }
    await world.awaitPages()
    return { world, close }
  } catch (error) {
    close()
    throw error
  }
}

/** The most of each kind of work `watch` counts over `READ` frames of `world`. */
async function readFrames(world: CubeWorld, watch: WorkWatch) {
  const most = new Map<string, Work>()
  for (let k = 0; k < READ; k++) {
    watch.begin()
    await frameOf(world)
    const device = sessionOf(world).gpuDevice
    // A session with no device draws nothing: there is no work of it to read.
    if (!device) throw new Error('COST_WORLD_HAS_NO_DEVICE')
    for (const work of await watch.end(device)) {
      const key = `${work.pass}\u0000${work.program}\u0000${work.kind}`
      const kept = most.get(key)
      if (!kept || work.size > kept.size || (work.size === kept.size && work.calls > kept.calls))
        most.set(key, work)
    }
  }
  return [...most.values()]
}

/** The world of `state` opened, brought to where it is read, read; whether it held first. */
async function readState(state: State, watch: WorkWatch) {
  const { world, close } = await openCubes(
    state === 'many' ? MANY : 1,
    state === 'rest',
    state === 'empty',
  )
  try {
    let holds = true
    if (state === 'rest') holds = await held(world)
    else for (let k = 0; k < WARM; k++) await frameOf(world)
    // A view the engine would hold is drawn on as a reader of its times draws it.
    const still = state === 'rest' || state === 'empty'
    const reader = still ? await world.diagnostic.time.open({ drawStill: true }) : undefined
    try {
      return { works: await readFrames(world, watch), holds }
    } finally {
      reader?.close()
    }
  } finally {
    close()
  }
}

/** Every world read, one after the other, under one watch installed before the first opens. */
export async function run(): Promise<CostReading> {
  const errors: string[] = []
  const watch = watchWork()
  const works = {} as Record<State, Work[]>
  let holds = true
  try {
    for (const state of STATES) {
      try {
        const read = await readState(state, watch)
        works[state] = read.works
        if (state === 'rest') holds = read.holds
      } catch (error) {
        works[state] = []
        errors.push(`${state}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  } finally {
    watch.restore()
  }
  return { works, held: holds, errors }
}
