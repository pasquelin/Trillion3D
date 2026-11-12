// A workgroup of a shipped compute kernel run on the processor (`shaderRun`), its barriers kept: what
// a lane hands the others through workgroup memory — a scan's value (`laneScan`), a fold's
// (`foldStep`), a word its first lane loads for all (`workgroupUniformLoad`) — learnt by a run of
// every lane, then handed back in the next, the buffers each run wrote restored between, until a
// run learns what it was handed.
import { shaderRun } from '../../../packages/sdk-browser/src/materials/texture/shaderRun.fixture.ts'
import { WORKGROUP_THREADS } from '../../../packages/sdk-browser/src/gpu/dispatch/grid.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

/** The lanes of the engine's one-dimensional workgroup. */
const LANES = WORKGROUP_THREADS

type Ref = { get: () => number }
type Span = number[]

/** What one run of the lanes learnt: each call's lane values, by the call's rank in its lane. */
type Learnt = { scans: number[][]; folds: Span[][]; loads: number[][] }

const fresh = (): Learnt => ({ scans: [], folds: [], loads: [] })

/**
 * The stand-ins of a run of lanes over what `taught` learnt — none learnt, the first run's —: each
 * lane's `n`th scan, fold and uniform load either kept (`learn`) or answered from every lane's
 * (`taught`), and the scan's sums as `laneSums` holds them after the call.
 */
function standIns(learnt: Learnt, taught: Learnt | undefined, sums: number[]) {
  const calls = { scan: 0, fold: 0, load: 0, lane: 0 }
  return {
    /** The lane that runs now, its calls ranked from 0. */
    enter(lane: number) {
      calls.scan = calls.fold = calls.load = 0
      calls.lane = lane
    },
    laneScan(lane: number, value: number) {
      const at = calls.scan++
      ;(learnt.scans[at] ??= [])[lane] = value
      const values = taught?.scans[at] ?? []
      let inclusive = 0,
        total = 0
      for (let other = 0; other < LANES; other++) {
        total += values[other] ?? 0
        if (other <= lane) inclusive += values[other] ?? 0
      }
      sums[LANES - 1] = total
      return inclusive
    },
    foldStep(lane: number, span: Span) {
      const at = calls.fold++
      ;(learnt.folds[at] ??= [])[lane] = span
      const spans = taught?.folds[at] ?? []
      // Each word a `u32`: a complement JavaScript holds below 0 is the large word it stands for.
      return [0, 1].map((c) => Math.max(0, maxOf(spans.map((each) => (each?.[c] ?? 0) >>> 0))))
    },
    // The first lane's word, which it stored before the load's barrier.
    workgroupUniformLoad(pointer: Ref) {
      const at = calls.load++,
        value = pointer.get()
      ;(learnt.loads[at] ??= [])[calls.lane] = value
      return taught?.loads[at]?.[0] ?? value
    },
  }
}

/** Runs a workgroup takes at most before what its lanes hand each other settles. */
const MOST_RUNS = 6

/**
 * Runs workgroup `wg` of `n` of the entry `entry` of `code` over `scope` — its bindings — on the
 * processor, as the GPU runs it: every lane, the last first so that the first lane's writes after a
 * barrier come after the others' reads, run after run, each handed what the run before learnt the
 * lanes hand each other, until a run learns what it was handed — that run's writes are the
 * workgroup's. `held` are the bytes the kernel may write, restored before each run; `shared` the
 * workgroup variables, each its value at the workgroup's start.
 */
export function runWorkgroup(
  code: string,
  entry: string,
  scope: object,
  [wg, n]: [number[], number[]],
  held: readonly Uint8Array[],
  shared: Record<string, number>,
) {
  const before = held.map((bytes) => bytes.slice())
  let taught: Learnt | undefined
  for (let run = 0; ; run++) {
    if (run === MOST_RUNS) throw new Error(`${entry}: its lanes never agree`)
    if (run) held.forEach((bytes, at) => bytes.set(before[at]))
    const learnt = fresh(),
      sums = new Array<number>(2 * LANES).fill(0)
    const lanes = standIns(learnt, taught, sums)
    const program = shaderRun<Record<string, (...args: unknown[]) => void>>(code, [entry], {
      ...scope,
      ...shared,
      laneSums: sums,
      laneScan: lanes.laneScan,
      foldStep: lanes.foldStep,
      workgroupUniformLoad: lanes.workgroupUniformLoad,
      workgroupBarrier: () => {},
    })
    for (let lane = LANES - 1; lane >= 0; lane--) {
      lanes.enter(lane)
      program[entry]([wg[0], wg[1], 0], lane, [n[0], n[1], 1])
    }
    if (taught && JSON.stringify(learnt) === JSON.stringify(taught)) return
    taught = learnt
  }
}
