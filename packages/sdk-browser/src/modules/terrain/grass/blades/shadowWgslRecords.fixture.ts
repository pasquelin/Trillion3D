// What the shadows' records tests share (`shadowWgslRecords.test.ts`,
// `shadowWgslRecordsOrder.test.ts`): the records run phase after phase over the pool's pages.
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import {
  BLADE_SHADOW_COUNTERS,
  BLADE_SHADOW_PHASE_COUNT,
  BLADE_SHADOW_PHASE_MOVING,
  BLADE_SHADOW_PHASE_SPILLED,
  BLADE_SHADOW_PHASE_UNCACHED_FIRST,
  BLADE_SHADOW_PHASE_UNCACHED_LAST,
  bladeShadowRecordsWgsl,
} from './shadowWgsl.ts'
import { type V2 } from './shadowWgsl.fixture.ts'

/** The phases the moving pages' cost is counted in, and those they are listed in, in their order. */
export const COUNTING = [
  BLADE_SHADOW_PHASE_COUNT,
  BLADE_SHADOW_PHASE_UNCACHED_FIRST,
  BLADE_SHADOW_PHASE_UNCACHED_LAST,
]

export const LISTING = [BLADE_SHADOW_PHASE_MOVING, BLADE_SHADOW_PHASE_SPILLED]

type Ref = { get(): number; set(v: number): void }

/** The atomics a thread runs on the processor, each answer handed through `step`, which runs there
 *  what another thread does between two of its steps. */
export const steppedAtomics = (step: <T>(value: T) => T) => ({
  atomicSub: (p: Ref, value: number) => {
    const old = p.get()
    p.set(old - value)
    return step(old)
  },
  atomicAdd: (p: Ref, value: number) => {
    const old = p.get()
    p.set(old + value)
    return step(old)
  },
  atomicLoad: (p: Ref) => step(p.get()),
  atomicCompareExchangeWeak: (p: Ref, compare: number, value: number) => {
    const old = p.get()
    if (old === compare) p.set(value)
    return step({ old_value: old, exchanged: old === compare })
  },
})

/** The records' functions over a scope of their own: `pages` records, the counters, a room of
 *  `room` items and `cells` cells. */
export function recordsRun(pages: number, room: number, cells: number) {
  // What runs after a thread's `steps`-th atomic step, before its next (`midway`): another
  // thread's work.
  let midway: (() => void) | undefined,
    steps = 0
  const step = <T>(value: T) => {
    if (--steps > 0) return value
    const between = midway
    midway = undefined
    between?.()
    return value
  }
  const scope = {
    shade: { room, cells, turn: 0 },
    counters: new Array<number>(BLADE_SHADOW_COUNTERS).fill(0),
    records: new Array<number>(pages).fill(0),
    ...steppedAtomics(step),
  }
  /** `work` run by another thread between the next thread's `after`-th atomic step and its next. */
  const interleave = (work: () => void, after = 1) => {
    midway = work
    steps = after
  }
  /** The work `interleave` left waiting, run where the thread took fewer steps. */
  const settle = () => {
    steps = 0
    step(undefined)
  }
  const run = shaderRun<{
    bladeShadowMarkCleared(at: number): void
    bladeShadowCounted(at: number, uncached: boolean, phase: number): boolean
    bladeShadowCount(at: number, cost: V2): void
    bladeShadowListing(at: number, phase: number): boolean
    bladeShadowDecide(at: number, wanted: boolean): void
    bladeShadowAsks(at: number): boolean
    bladeShadowSettle(at: number, cost: V2): void
    bladeShadowStill(at: number): boolean
    bladeShadowDemoted(at: number): boolean
    bladeShadowPromoted(at: number, cost: V2): boolean
    bladeShadowStillRoom(): number[]
    bladeShadowLetGo(at: number): number
    bladeShadowForget(at: number): void
    bladeShadowAdmitted(record: number, cost: V2): boolean
  }>(
    wgslModule(bladeShadowRecordsWgsl),
    [
      'bladeShadowMarkCleared',
      'bladeShadowCounted',
      'bladeShadowCount',
      'bladeShadowListing',
      'bladeShadowDecide',
      'bladeShadowAsks',
      'bladeShadowSettle',
      'bladeShadowStill',
      'bladeShadowDemoted',
      'bladeShadowPromoted',
      'bladeShadowStillRoom',
      'bladeShadowLetGo',
      'bladeShadowForget',
      'bladeShadowAdmitted',
    ],
    scope,
  )
  return { run, scope, interleave, settle }
}
