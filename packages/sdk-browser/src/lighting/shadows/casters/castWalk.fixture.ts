// Sequences of frames the diff's walk of listed placements is proven over (`castDiffList.ts`): placements moved, moved
// back, carried far, removed, moved and removed in one frame, their words turned, their worlds turned under the same box,
// arrivals, the placements grown and their words' count after them, the views, images dropped after their kernels were
// encoded. Two kernels play them: one walks every
// placement, as the diff did before it walked a list; the other walks the list the CPU takes as the engine takes it, its
// writers noting what they wrote (the roots pass its boxes, the upload its words). The unit test runs the shipped text in
// JavaScript (`castDiffKernel.fixture.ts`); the GPU proof runs it on a device (`tests/gpu/paged-shadow/cast-walk.gpu.ts`).
import { noteMoved, noteMovedRank, movedList } from '../../../placement/roots/rootMoves.ts'
import {
  MOBILITY_CACHE_STATIC,
  MOBILITY_DEFORMS,
  MOBILITY_MOVING,
  MOBILITY_OFFSET_INVALIDATES,
  MOBILITY_SHADOWLESS,
} from '../mobilityBits.ts'
import {
  askCasts,
  castsWalked,
  createCastFollow,
  noteWords,
  takeCastWalk,
  walkSubmitted,
} from './castDiffList.ts'
import { CAST_HEADER_WORDS, CAST_RECORD_WORDS } from './castChanges.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'

/** What a frame asks of a kernel (`castDiffKernel.fixture.ts`, `frame`): `walk` the listed placements, none for every one. */
export type WalkAsk = {
  diff: boolean
  state: boolean
  quiet: boolean
  roots: number
  views: number
  arrivals: readonly number[]
  walk?: readonly number[]
}
/** A kernel the frames play on: its placements' boxes, words, worlds and words' count set, its frames run. */
interface WalkKernel {
  place(r: number, box: number[] | null, word: number): void
  world(r: number, x: number): void
  count(n: number): void
  frame(ask: WalkAsk): void | Promise<void>
}
/** A change of one placement: its box (none for `null`), its word, or its world turned. */
type WalkEdit = { rank: number; box?: number[] | null; word?: number; turn?: true }
/** A frame: its changes, the placements, those the words hold, the views and the arrivals; whether
 *  its image is dropped after its kernels were encoded, which then never run. */
type WalkFrame = {
  edits: WalkEdit[]
  roots: number
  count: number
  views: number
  arrivals: number[]
  dropped: boolean
}

/** Dyadic boxes, exact in any precision: three near, one carried past the sweep's reach. */
const BOXES = [
  [0, 0, 0, 2, 2, 2],
  [4, 0, 0, 6, 2, 2],
  [8, 0, 0, 10, 2, 2],
  [512, 0, 0, 514, 2, 2],
]
const WORDS = [
  0,
  MOBILITY_MOVING,
  MOBILITY_DEFORMS,
  MOBILITY_MOVING | MOBILITY_DEFORMS,
  MOBILITY_SHADOWLESS,
  MOBILITY_CACHE_STATIC,
  MOBILITY_OFFSET_INVALIDATES,
]

/** `frames` frames over `capacity` placements, drawn from `seed`. */
export function walkFrames(seed: number, capacity: number, frames: number) {
  const next = lcgRandom(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!
  let roots = Math.ceil(capacity / 2),
    count = roots,
    views = 1
  const out: WalkFrame[] = []
  for (let f = 0; f < frames; f++) {
    if (next() < 0.15) roots = Math.min(capacity, roots + 1 + Math.floor(next() * 4))
    // The words' count follows the placements, or runs ahead of those the roots hold.
    const lead = next()
    if (lead < 0.4) count = roots
    else if (lead < 0.5) count = Math.min(capacity, roots + 1 + Math.floor(next() * 3))
    if (next() < 0.05) views = 3 - views
    const edits: WalkEdit[] = [],
      arrivals: number[] = []
    for (let k = Math.floor(next() * 5); k > 0; k--) {
      const rank = Math.floor(next() * roots),
        kind = next()
      if (kind < 0.3) edits.push({ rank, box: pick([...BOXES, null]) })
      else if (kind < 0.55) edits.push({ rank, word: pick(WORDS) })
      else if (kind < 0.65) edits.push({ rank, turn: true })
      else if (kind < 0.75) edits.push({ rank, box: pick(BOXES) }, { rank, box: null })
      else if (kind < 0.85) arrivals.push(rank)
      else edits.push({ rank, box: pick(BOXES), word: pick(WORDS) })
    }
    out.push({ edits, roots, count, views, arrivals, dropped: next() < 0.05 })
  }
  return out
}

/** Records of a list (`castChanges.ts`), each its words joined, in order: the GPU's appends take any order, the list says the same. */
export function recordsOf(changes: readonly number[]) {
  const records = Math.min(changes[0]!, (changes.length - CAST_HEADER_WORDS) / CAST_RECORD_WORDS)
  const at = (k: number) => CAST_HEADER_WORDS + k * CAST_RECORD_WORDS
  return Array.from({ length: records }, (_, k) => changes.slice(at(k), at(k + 1)).join(' ')).sort()
}

/** The CPU beside the kernels: what the diff follows, the boxes the roots pass derived, the arrivals not told, each
 *  placement's box, word and world, the placements, the words' count, the roots pass's writes. */
function createWalkCpu() {
  return {
    follow: createCastFollow(),
    derived: movedList(),
    pending: new Set<number>(),
    held: new Map<number, { box: number[] | null; word: number; world: number }>(),
    roots: 0,
    count: 0,
    written: 0,
  }
}
type WalkCpu = ReturnType<typeof createWalkCpu>

/** `frame`'s changes set on `kernels` and noted as their writers note them: the roots pass the boxes it derives (a
 *  world sent, a root added), the upload the words that moved and the placements its count moved over. Whether a
 *  word was written. */
function applyFrame(cpu: WalkCpu, frame: WalkFrame, kernels: readonly WalkKernel[]) {
  let wrote = false,
    boxed = frame.roots > cpu.roots
  for (const { rank, box, word, turn } of frame.edits) {
    const was = cpu.held.get(rank) ?? { box: null, word: 0, world: 0 }
    const box1 = box === undefined ? was.box : box,
      now = { box: box1, word: word ?? was.word, world: was.world + (turn ? 1 : 0) }
    cpu.held.set(rank, now)
    for (const kernel of kernels) {
      kernel.place(rank, now.box, now.word)
      kernel.world(rank, now.world)
    }
    if (box !== undefined || turn) noteMovedRank(cpu.derived, rank)
    boxed ||= box !== undefined || !!turn
    if (now.word !== was.word) noteWords(cpu.follow, rank, 1)
    wrote ||= now.word !== was.word
  }
  if (frame.roots > cpu.roots)
    noteMoved(
      cpu.derived,
      Array.from({ length: frame.roots - cpu.roots }, (_, k) => cpu.roots + k),
    )
  if (frame.count !== cpu.count) {
    for (const kernel of kernels) kernel.count(frame.count)
    noteWords(cpu.follow, Math.min(cpu.count, frame.count), Math.abs(frame.count - cpu.count))
    wrote = true
  }
  cpu.roots = frame.roots
  cpu.count = frame.count
  if (boxed) cpu.written++
  for (const rank of frame.arrivals) cpu.pending.add(rank)
  return wrote
}

/**
 * Plays `frames` on `full`, whose kernels walk every placement, and on `listed`, whose kernels walk the list the CPU
 * takes (`takeCastWalk`), the CPU following both as `followRoots` and `encodeCastDiff` do. `after` hears each frame
 * the kernels ran, its ask and how many placements the list held.
 */
export async function playWalks(
  frames: readonly WalkFrame[],
  full: WalkKernel,
  listed: WalkKernel,
  after: (frame: number, ask: WalkAsk, walked: number) => void | Promise<void>,
) {
  const cpu = createWalkCpu(),
    { follow, derived, pending } = cpu
  for (let f = 0; f < frames.length; f++) {
    const frame = frames[f]!
    const wrote = applyFrame(cpu, frame, [full, listed])
    const fresh = f === 0,
      { roots, written } = cpu
    const diff = askCasts(follow, fresh, wrote, roots, written, frame.views)
    const state = follow.stateOwed > 0
    if (!diff && !state) continue
    const ask = { roots, diff, state }
    const walk = takeCastWalk(follow, derived, ask, (into) => pending.forEach((r) => into.mark(r)))
    const arrivals = [...pending].sort((a, b) => a - b)
    const asked = { ...ask, quiet: fresh, views: frame.views, arrivals }
    castsWalked(follow, ask, written)
    // A dropped image runs neither kernel, and tells no submit: its arrivals wait for the next.
    if (frame.dropped) continue
    await full.frame(asked)
    await listed.frame({ ...asked, walk: walk && [...walk] })
    // A submitted state run told the arrivals it read (`clearArrivals`).
    if (walkSubmitted(follow)) pending.clear()
    await after(f, asked, walk ? walk.length : roots)
  }
}
