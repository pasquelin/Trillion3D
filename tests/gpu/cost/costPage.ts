// The page of the cost-per-image proof (#1598): the cube chart (`bench/kit/charts/cube.ts`) in fresh
// worlds on Dawn of one size, each read for a few frames by what each pass dispatched and drew
// (`passWork.ts`), the most of each kind of work over those frames:
// - `one`: one cube turning, framed as the chart frames it;
// - `many`: `MANY` cubes turning, framed whole;
// - `reference`: `REFERENCE` cubes turning, framed whole: the smallest world where every mechanism of
//   a large scene already runs, the many world's rule of growth read from it (`growthRule.ts`);
// - `rest`: one cube stood still (the chart's pause), the world drawn until the engine holds its
//   image, then drawn on as a still view is drawn for a reader of its times (`drawStill`);
// - `empty`: one cube turning out of a view of nothing — the camera looks up past the room, which
//   has no ceiling and draws no sky —, drawn as a still view is.
// Every world at the `fine` preset (`PRESET`), never `'auto'`, the chart's ground grid shown as it
// is at first (#1612): its pass is read with the others'.
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { QualityPreset } from '../../../packages/sdk-core/src/runtime/qualityNames.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { cube } from '../../../bench/kit/charts/cube.ts'
import { held } from '../frame/referenceWorld.ts'
import { drawFrame, ENGINE, openOnCanvas, SIZE } from '../ghost/ghostWorld.ts'
import { TREE_SPAN } from '../../../packages/sdk-browser/src/geometry/dag/placement/placementTree.ts'
import { watchWork, workKey, type Work, type WorkWatch } from './passWork.ts'

/** The quality preset every world opens at: the level the owner's browser gets on this machine,
 *  every group `fine` — never `'auto'`, whose benchmark gives the bench every group `balanced`,
 *  where the diffuse grid gathers the bounce and no view probe is cast, the probes whose work
 *  the empty view's rule reads (`cube-budget.gpu.ts`). */
const PRESET: QualityPreset = 'fine'

/** The cubes of the many world: twenty rows of twenty. */
export const MANY = 400
/** The cubes of the reference world: one more than a group of the placement tree holds, the fewest
 *  a world opens its tree, its levels and its shadow classes with (`treeAsked`, `TREE_SPAN`). */
export const REFERENCE = TREE_SPAN + 1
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
export const STATES = ['one', 'reference', 'many', 'rest', 'empty'] as const
export type State = (typeof STATES)[number]

/** What the page answers: the preset its worlds opened at, each world's work, whether the still
 *  one held before it was drawn on, and the errors its worlds raised. */
export interface CostReading {
  preset: QualityPreset
  works: Record<State, Work[]>
  held: boolean
  errors: string[]
}

/** A world of `count` cubes on a canvas of `SIZE`, at `PRESET`, standing where `still`, its camera
 *  looking up where `empty`; no frame drawn. */
const openCubes = (count: number, still: boolean, empty: boolean) =>
  openOnCanvas(
    SIZE,
    STEP_MS,
    (world) => {
      cube.dress(world, ENGINE).onChange({ count, pause: still, groundGrid: true })
      if (!empty) return
      const { x, y, z } = world.camera.position
      world.camera.lookAt(x, y + UP, z - 1)
      world.camera.updateMatrixWorld(true)
    },
    { quality: { preset: PRESET } },
  )

/** The most of each kind of work `watch` counts over `READ` frames of `world`. */
async function readFrames(world: World, watch: WorkWatch) {
  const most = new Map<string, Work>()
  for (let k = 0; k < READ; k++) {
    watch.begin()
    await drawFrame({ world })
    const device = sessionOf(world).gpuDevice
    // A session with no device draws nothing: there is no work of it to read.
    if (!device) throw new Error('COST_WORLD_HAS_NO_DEVICE')
    for (const work of await watch.end(device)) {
      const key = workKey(work)
      const kept = most.get(key)
      if (!kept || work.size > kept.size || (work.size === kept.size && work.calls > kept.calls))
        most.set(key, work)
    }
  }
  return [...most.values()]
}

/** The cubes of the worlds of more than one. */
const COUNTS: Partial<Record<State, number>> = { reference: REFERENCE, many: MANY }

/** The world of `state` opened, brought to where it is read, read; whether it held first. */
async function readState(state: State, watch: WorkWatch) {
  const { world, close } = await openCubes(COUNTS[state] ?? 1, state === 'rest', state === 'empty')
  try {
    let holds = true
    if (state === 'rest') holds = await held(world)
    else for (let k = 0; k < WARM; k++) await drawFrame({ world })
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
  return { preset: PRESET, works, held: holds, errors }
}
