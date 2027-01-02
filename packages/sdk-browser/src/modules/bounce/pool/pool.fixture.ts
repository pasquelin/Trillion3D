// The pool's kernels (`poolWgsl.ts`) run as JavaScript (`shaderRun`), a thread after the other in the order the pass dispatches them: its
// slots, its table, its marks and its queue as plain arrays a test reads, the images it is given one at a time.
import {
  BOUNCE_SETTINGS,
  probeQueueFor,
  probeQueueShapeOf,
} from '../../../../../sdk-core/src/bounce/contracts.ts'
import {
  createBounceCascades,
  type BounceCascades,
} from '../../../../../sdk-core/src/bounce/cascades.ts'
import { probeViewChange, VIEW_MOVED, VIEW_TURNED } from '../../../frame/render/probeView.ts'
import { poolEntryOf } from './poolCells.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { simulatedAtlas, ATLAS_CALLS } from '../../../lighting/bounce/atlas.fixture.ts'
import { WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { PROBE_QUEUE_WORDS } from '../probes/probeQueueWgsl.ts'
import { viewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { POOL_SHADER } from './poolWgsl.ts'
import { POOL_ORDERED_SHADER, runsInOrder } from './poolOrderedWgsl.ts'
import {
  POOL_ADAPTIVE,
  POOL_SLOT,
  POOL_WORK,
  freshWork,
  poolLimits,
  poolShapeOf,
} from '../../../lighting/bounce/pool/poolLayout.ts'

/** The probes the fixture's pool queues at most, whatever its slots: the world's pool. */
export const POOL_QUEUE = BOUNCE_SETTINGS.probePool

/** The frames a probe nothing reads is kept by default, and the factor the temporary atlas is divided by: the view probes' own. */
const { framesToKeepProbes: KEEP_FRAMES, temporaryAtlasDownsample: ATLAS_DOWNSAMPLE } =
  viewProbeSettings().cache

/** The probes a frame queues for `budget` at the default factor of the temporary atlas (`probeQueueFor`). */
export const queueFor = (budget: number) => probeQueueFor(budget, ATLAS_DOWNSAMPLE)

/** A probe the pool queued: its slot, its level, whether it is a first trace (read from the slot as the pass found it), whether its map is
 *  traced at half its side, its cell. */
export type QueuedProbe = {
  slot: number
  level: number
  fresh: boolean
  down: boolean
  cell: number[]
}

/** What an image asks of the pool: its rank (the frame number), the eye, whether the lights changed, whether it is a full update (every probe
 *  given back and traced, at no budget), the budget in probes (`probesPerFrame`), the frames a probe nothing reads is kept (the default of the view probes' settings without) and the squares of
 *  the distances, in metres, the cost of a probe changes at: past the first a quarter of a map, within the second four maps (the pass's
 *  own are the view probes' settings, `pool.ts`) and, under an orthographic view, the direction it looks along. */
export type PoolImage = {
  rank: number
  eye: ArrayLike<number>
  restart?: boolean
  full?: boolean
  /** Every probe given back, those read traced within the budget (`BouncePool.resume`). */
  giveBack?: boolean
  budget: number
  keep?: number
  distances?: [number, number]
  /** The direction an orthographic view looks along; none under a perspective one. */
  forward?: number[]
  /** Whether what the traces read moved with no restart said (`PoolParams.inputsMoved`): none without. */
  inputs?: boolean
  /** The view it is drawn for: one and the same without. */
  view?: object
  /** What the view frames, in radians about its eye: it turned where this changed. */
  heading?: number
  /** What the pool was told the view did, where its own parameters say it: judged from the images without. */
  told?: { moved: boolean; turned: boolean }
}

const NAMES = [
  'clearWork',
  'stampChange',
  'clearIndirection',
  'updateProbes',
  'updateAdaptive',
  'allocateProbes',
  'allocateAdaptive',
  'countProbes',
  'cutProbes',
  'emitProbes',
  'tallyProbes',
  'publishTable',
] as const

/**
 * The pool over `cascades` with `slotCount` slots, its own state and its kernels run as the shipped text. `marked` reads the cells
 * marked since the last image, `image` runs the pass (the marks are the image's alone: cleared once it ran) and answers the probes
 * it queued. The published table, where given, takes the table the pass publishes.
 */
export function simulatedPool(
  cascades: BounceCascades,
  slotCount: number,
  published?: ReturnType<typeof simulatedAtlas>,
  adaptive = false,
  /** Whether each kernel's threads run last first: no result may follow the order the card runs them in. */
  reversed = false,
  /** Whether the kernels are a reference's, which take their slots and the budget in order (`POOL_ORDERED_SHADER`). */
  ordered = false,
) {
  const slots = new Uint32Array(slotCount * POOL_SLOT.words)
  const shape = poolShapeOf(cascades)
  const table = new Uint32Array(shape.entries)
  const work = freshWork(slotCount)
  const marks = new Uint32Array(shape.markWords)
  const probeQueue = new Uint32Array(POOL_QUEUE * PROBE_QUEUE_WORDS)
  const bounce: Record<string, unknown> = {
    counts: [cascades.size, cascades.levels.length, cascades.cells, slotCount],
    frame: [1, 0, 0, 0],
    eye: [0, 0, 0, 0],
    forward: [0, 0, 0, 0],
    levels: [],
  }
  // The world's pool takes no adaptive probes: its buffers are never read.
  const adaptiveProbes = new Uint32Array(adaptive ? shape.entries * POOL_ADAPTIVE.probes : 1)
  const misses = new Uint32Array(adaptive ? shape.entries * 4 : 1)
  const pool = {
    room: 0,
    keep: 0,
    cap: 0,
    fullUpdate: 0,
    distances: [0, 0],
    adaptive: adaptive ? 1 : 0,
    inputsMoved: 0,
    viewTurned: 0,
  }
  const kit = shaderRun<Record<(typeof NAMES)[number], (id?: number[]) => void>>(
    ordered ? POOL_ORDERED_SHADER : POOL_SHADER,
    [...NAMES],
    {
      ...ATLAS_CALLS,
      bounce,
      pool,
      slots,
      table,
      work,
      marks,
      adaptive: adaptiveProbes,
      misses,
      probeQueue,
      publishedOut: published,
      // A cell's coordinates are signed words in the slots and the queue.
      bitcast_vec3i: (v: number[]) => v.map((x) => x | 0),
    },
  )
  const over = (name: (typeof NAMES)[number], threads: number) => {
    if (ordered && runsInOrder(name)) return void kit[name]()
    for (let k = 0; k < threads; k++) kit[name]([reversed ? threads - 1 - k : k, 0, 0])
  }
  /** A kernel a slot, over the groups `sizeSlots` writes from `high`. */
  const overSlots = (name: (typeof NAMES)[number]) =>
    over(name, Math.ceil(work[POOL_WORK.high] / WORKGROUP_THREADS) * WORKGROUP_THREADS)
  const oneView = {}
  return {
    slots,
    table,
    work,
    marks,
    /** The adaptive probes of each entry (two words an entry) and the interpolation misses (four words an entry: their count, the sums by axis). */
    adaptiveProbes,
    misses,
    /** The cell `x, y, z` of `level` is read by the image. */
    mark(level: number, x: number, y: number, z: number) {
      const entry = poolEntryOf(cascades, level, x, y, z)
      marks[entry >> 5] |= 1 << (entry & 31)
    },
    /** What the last pass counted: probes alive, those holding nothing, those not traced since the lights last changed, the marks refused in all. */
    tally: () => ({
      live: work[POOL_WORK.live],
      unfilled: work[POOL_WORK.unfilled],
      refreshing: work[POOL_WORK.refreshing],
      refused: work[POOL_WORK.refused],
      free: work[POOL_WORK.free],
      marked: work[POOL_WORK.marked],
    }),
    /** The slot + 1 the lit passes read for the entry (zero for none). */
    visible: (entry: number) => table[entry] >>> 16,
    /** One image's pass, its kernels in order; the probes it queued. */
    image(image: PoolImage): QueuedProbe[] {
      bounce.frame = [1, 0, image.rank, 0]
      bounce.eye = [...Array.from(image.eye), 0]
      bounce.forward = image.forward ? [...image.forward, 1] : [0, 0, 0, 0]
      bounce.levels = cascades.levels.map(({ base, spacing }) => ({ base: [...base], spacing }))
      const full = image.full ?? false
      Object.assign(
        pool,
        poolLimits(
          image.budget,
          full,
          probeQueueShapeOf(image.budget, ATLAS_DOWNSAMPLE, full, POOL_QUEUE).probes,
          full || image.giveBack,
        ),
      )
      pool.keep = image.keep ?? KEEP_FRAMES
      pool.distances = image.distances ?? [40 * 40, 0]
      over('clearIndirection', table.length)
      overSlots('updateProbes')
      overSlots('updateAdaptive')
      // The view judged against its own last image, as the engine tells the pool (`followProbeInputs`).
      const [x, y, z] = image.forward ?? Array.from(image.eye)
      const framed = new Float64Array(16).fill(image.heading ?? 0)
      const change = probeViewChange(image.view ?? oneView, {
        eye: Float64Array.from(image.eye),
        viewPoint: Float64Array.of(x!, y!, z!, image.forward ? 0 : 1),
        viewProjection: framed,
      })
      pool.inputsMoved = image.inputs || (image.told?.moved ?? change & VIEW_MOVED) ? 1 : 0
      pool.viewTurned = (image.told?.turned ?? change & VIEW_TURNED) ? 1 : 0
      over('clearWork', POOL_WORK.stack)
      if (image.restart) kit.stampChange()
      over('allocateProbes', shape.markWords)
      over('allocateAdaptive', shape.entries)
      overSlots('countProbes')
      // The probes first traced in this pass: those the slots hold never traced as the pass finds them.
      const first = new Set<number>()
      for (let slot = 0; slot < slots.length / POOL_SLOT.words; slot++)
        if (
          slots[slot * POOL_SLOT.words + POOL_SLOT.owner] &&
          !slots[slot * POOL_SLOT.words + POOL_SLOT.tracedAt]
        )
          first.add(slot)
      kit.cutProbes()
      overSlots('emitProbes')
      overSlots('tallyProbes')
      // The next image's marks begin on a cleared bitmap (`BouncePool.clear`).
      marks.fill(0)
      if (published) over('publishTable', shape.tableTexels)
      const queued = Math.min(work[POOL_WORK.queued], POOL_QUEUE)
      return Array.from({ length: queued }, (_, at) => {
        const word = probeQueue[at * PROBE_QUEUE_WORDS]
        return {
          slot: word & 0xffff,
          level: (word >>> 16) & 0xff,
          fresh: first.has(word & 0xffff),
          down: (word & (1 << 24)) !== 0,
          cell: [1, 2, 3].map((word) => probeQueue[at * PROBE_QUEUE_WORDS + word] | 0),
        }
      })
    },
  }
}

/** The cells, from the one the eye is in, a city-sized scene reads around it along each axis (`cityPool`): more cells in the finest level
 *  than the queue holds. */
export const CITY_REACH = 7

/** A city-sized scene read around an eye: every cell within `CITY_REACH` of the cell the eye is in, in the two
 *  finest levels, marked; the pool run as its shipped kernels, and a pass of it (`image`) answering the probes it queued —
 *  each its slot, its level, whether it is a first trace, its cell. */
export function cityPool(eye: number[], reversed = false, ordered = false) {
  const cascades = createBounceCascades([0, 0, 0, 200, 30, 200])
  cascades.follow(eye)
  const pool = simulatedPool(cascades, cascades.probes, undefined, false, reversed, ordered)
  const read = () => {
    for (let level = 0; level < 2; level++) {
      const base = cascades.levels[level].spacing
      const at = eye.map((v) => Math.floor(v / base))
      for (let dz = -CITY_REACH; dz <= CITY_REACH; dz++)
        for (let dy = -CITY_REACH; dy <= CITY_REACH; dy++)
          for (let dx = -CITY_REACH; dx <= CITY_REACH; dx++)
            pool.mark(level, at[0] + dx, at[1] + dy, at[2] + dz)
    }
  }
  return { cascades, pool, read }
}

/** The levels around an eye at `eye` and a pool of `capacity` probes over them. */
export function poolAt(eye: number[], capacity = 64, adaptive = false, reversed = false) {
  const cascades = { ...createBounceCascades([0, 0, 0, 10, 10, 10]), probes: capacity }
  cascades.follow(eye)
  const pool = simulatedPool(cascades, capacity, undefined, adaptive, reversed)
  /** The cell `dx, dy, dz` cells from the one the eye is in, in the level. */
  const around = (level: number, dx: number, dy: number, dz: number) => {
    const spacing = cascades.levels[level].spacing
    return [dx, dy, dz].map((d, axis) => Math.floor(eye[axis] / spacing) + d) as [
      number,
      number,
      number,
    ]
  }
  const entryOf = (level: number, [x, y, z]: number[]) => poolEntryOf(cascades, level, x, y, z)
  return { cascades, pool, around, entryOf }
}
