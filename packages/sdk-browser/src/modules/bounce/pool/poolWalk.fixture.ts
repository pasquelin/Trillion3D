// A pool as the images of several views drive it (`probeEncode.ts`), its card the shipped kernels (`simulatedPool`): the statistics come
// back when the walk says, an image may be lost or undecided, and a ledger of its own keeps when each probe was traced, for whom.
import {
  createBounceCascades,
  type BounceCascades,
} from '../../../../../sdk-core/src/bounce/cascades.ts'
import { BOUNCE_SETTINGS } from '../../../../../sdk-core/src/bounce/contracts.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'
import { POOL_PARAMS, POOL_SLOT, POOL_WORK } from '../../../lighting/bounce/pool/poolLayout.ts'
import { poolEntryOf } from './poolCells.fixture.ts'
import { simulatedPool } from './pool.fixture.ts'
import { poolParts } from './poolParts.fixture.ts'
import { createBouncePool } from './pool.ts'

/** The walk's clock: one more at each change and each pass, so a trace is before a change or after it. `world`, the world's last change. */
export type WalkClock = { now: number; world: number }
/** A view of the walk: its key, where it stands and looks, its images so far, and the clock at its last move. */
export type WalkView = { key: object; x: number; heading: number; images: number; moved: number }
/** How an image goes: drawn, its encoder lost, its hits' shading undecided, the cache frozen. */
export type WalkImage = 'drawn' | 'lost' | 'undecided' | 'frozen'
/** A probe of the ledger: its cell, the view whose image took it, and the clock at each of its traces. */
type Probe = { entry: number; cell: number[]; by: object; traces: number[] }

/** The statistics of a pass, each the count of its name in the card's work. */
const STATS = ['live', 'unfilled', 'refreshing', 'refused', 'queued', 'marked'] as const
const SIDE = 8
const LEVELS = { ...BOUNCE_SETTINGS, cascadeLevels: 1, cascadeSize: SIDE }
const BESIDE = [0, 1, 2].flatMap((axis) =>
  [-1, 1].map((step) => [0, 1, 2].map((k) => (k === axis ? step : 0))),
)

/** How a flaw begins: the light a view reads is older than a change, or lacks the maps of the cells its own images opened. */
export const OLD = 'old light'
const OPENED = 'its own cells'

/** The cells from `base`, the corner of the levels, `view` reads at its next image: those before it, and two its jitter turns over
 *  from one image to the next. */
function cellsRead({ x, heading, images }: WalkView, base: ArrayLike<number>) {
  const turn = images % 4
  const cells = [[0, 0], [0, 1], [1, 0], [1, 1], [2, turn & 1], [turn >> 1, 2]] // prettier-ignore
  const at = (dx: number, dz: number) => [x + dx + base[0], (heading >> 1) + base[1], dz + base[2]]
  return cells.map(([far, side]) => (heading & 1 ? at(side, 3 - far) : at(far, 3 + side)))
}

/** The statistics' staging buffers of `device` map when the walk lands them (`land`), in their order. */
function heldMappings(device: GPUDevice) {
  const waiting: { at: number; land: () => void }[] = []
  let images = 0
  const create = device.createBuffer.bind(device)
  device.createBuffer = (descriptor) => {
    const buffer = create(descriptor)
    if (!descriptor.label?.includes('pool statistics')) return buffer
    const map = buffer.mapAsync.bind(buffer)
    buffer.mapAsync = async (...range) => {
      await new Promise<void>((land) => waiting.push({ at: images, land }))
      return map(...range)
    }
    return buffer
  }
  return {
    waiting: () => waiting.length,
    /** An image later: the statistics `late` images old or more are read. */
    async land(late: number) {
      images++
      while (waiting.length && images - waiting[0].at >= late) waiting.shift()!.land()
      await new Promise((read) => setImmediate(read))
    },
  }
}

/** The probes a card traced, as its slots and its queue say, on the walk's `clock`. */
function traceLedger(
  card: ReturnType<typeof simulatedPool>,
  cascades: BounceCascades,
  clock: WalkClock,
) {
  const probes = new Map<number, Probe>()
  const slotWord = (slot: number, word: number) => card.slots[slot * POOL_SLOT.words + word]
  const entryOf = (cell: number[]) => poolEntryOf(cascades, 0, cell[0], cell[1], cell[2])
  const at = (cell: number[]) => probes.get((card.table[entryOf(cell)] & 0xffff) - 1)
  /** Why the image `view` just drew may not be held, none where every probe it read is as the last change it depends on left it. */
  const flawOf = (view: WalkView, cells: number[][]) => {
    const since = Math.max(clock.world, view.moved)
    let opening: string | undefined
    for (const cell of cells) {
      const probe = at(cell)
      if (!probe) continue
      const last = probe.traces.at(-1) ?? 0
      if (last <= since)
        return `${OLD}: the probe of ${cell} was traced at ${last}, the change is at ${since}`
      for (const step of BESIDE) {
        const beside = at(cell.map((v, axis) => v + step[axis]))
        const map = beside?.traces.find((time) => time > since) ?? Infinity
        if (!beside || map <= last) continue
        // Its first trace: a cell opened since. One that another view opened is that view's own, and wakes this one never.
        const opened = !beside.traces.length || beside.traces[0] === map
        if (opened && beside.by !== view.key) continue
        opening = `${opened ? OPENED : OLD}: the probe of ${cell} read at ${last} the map beside it made at ${map}`
        if (!opened) return opening
      }
    }
    return opening
  }
  return {
    flawOf,
    /** A pass ran for `view`: the probes it gave back forgotten, those it gave and traced written down. */
    ran(view: WalkView, queued: ReturnType<typeof card.image>) {
      const now = ++clock.now
      for (let slot = 0; slot * POOL_SLOT.words < card.slots.length; slot++) {
        const owner = slotWord(slot, POOL_SLOT.owner)
        const held = probes.get(slot)
        const traced = queued.find((probe) => probe.slot === slot)
        if (!owner) probes.delete(slot)
        else if (!held || held.entry !== owner || (traced?.fresh && held.traces.length)) {
          const cell = [0, 1, 2].map((axis) => slotWord(slot, POOL_SLOT.cell + axis) | 0)
          probes.set(slot, { entry: owner, cell, by: view.key, traces: [] })
        }
        if (traced) probes.get(slot)!.traces.push(now)
      }
    },
  }
}

/** A pool of `slots` probes and its card, driven image by image. */
export async function walkedPool(clock: WalkClock, slots: number) {
  const { device, buffers, dispatches } = fakeDevice()
  const mappings = heldMappings(device)
  const { parts } = poolParts(device, false)
  const cascades = { ...createBounceCascades([0, 0, 0, 4, 4, 4], LEVELS), probes: slots }
  const pool = await createBouncePool(device, cascades, parts)
  const card = simulatedPool(cascades, slots)
  const ledger = traceLedger(card, cascades, clock)
  const words = (label: string) =>
    new Uint32Array(buffers.find((buffer) => buffer.label?.includes(`pool ${label}`))!.data!.buffer)
  const params = words('parameters'),
    work = words('work')
  let frame = 0
  const flaws = new Map<object, string | undefined>()
  /** The pass of `view` encoded, run by the card where its encoder is submitted. */
  const pass = (view: WalkView, budget: number, cells: number[][], lost: boolean) => {
    const encoder = device.createCommandEncoder()
    pool.clear(encoder, frame)
    const compute = encoder.beginComputePass()
    const from = dispatches.length
    const probesPerFrame = budget
    pool.dispatch(
      compute,
      {
        ...{ probesPerFrame, queueProbes: budget, keepFrames: 4, translucent: undefined },
        ...{ markDownsample: 1, interpolateDownsample: 1, downsampleSq: 0, supersampleSq: 0 },
      },
      undefined,
    )
    compute.end()
    const restart = dispatches.splice(from).some((run) => run.entryPoint === 'stampChange')
    if (lost) return dropSubmitted(encoder)
    for (const [x, y, z] of cells) card.mark(0, x, y, z)
    const { fullUpdate, inputsMoved, viewTurned } = POOL_PARAMS.at
    const told = { moved: params[inputsMoved] !== 0, turned: params[viewTurned] !== 0 }
    const queued = card.image({
      ...{ rank: frame, eye: [2, 2, 2], restart, full: params[fullUpdate] !== 0, budget, keep: 4 },
      told,
    })
    work.set(card.work.subarray(0, POOL_WORK.stats))
    pool.copy(encoder)
    device.queue.submit([encoder.finish()])
    commitSubmitted(encoder)
    pool.submitted()
    ledger.ran(view, queued)
    flaws.set(view.key, ledger.flawOf(view, cells))
  }
  return {
    pool,
    mappings,
    /** Whether the statistics read last are those the last pass the card ran left. */
    told: () => STATS.every((name) => pool.stats[name] === work[POOL_WORK[name]]),
    /** Why the last pass of the view does not let it hold. */
    flaw: (view: WalkView) =>
      flaws.has(view.key) ? flaws.get(view.key) : `${OLD}: it was never drawn`,
    /** The world changed, or `view` alone: what its last pass read is old. */
    changed(view?: WalkView) {
      for (const key of view ? [view.key] : flaws.keys())
        flaws.set(key, `${OLD}: a change since its last pass`)
    },
    /** An image of `view` in this pool, at `budget` probes. */
    image(view: WalkView, how: WalkImage, budget: number) {
      frame++
      pool.freeze(how === 'frozen')
      if (how === 'drawn' || how === 'lost')
        pass(view, budget, cellsRead(view, cascades.levels[0].base), how === 'lost')
      if (how === 'lost') flaws.set(view.key, `${OLD}: its last image was lost`)
    },
  }
}
