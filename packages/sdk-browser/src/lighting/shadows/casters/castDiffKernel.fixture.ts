// The diff kernel of the instances' boxes, run in JavaScript on the shipped text, and two boxes the tests move placements between.
import { CAST_DIFF_WGSL } from './castDiffWgsl.ts'
import { CAST_HEADER_WORDS, CAST_RECORD_WORDS } from './castChanges.ts'
import { ROOT_BOX_AXES, ROOT_BOX_DOUBLES } from '../../../placement/roots/rootWorldSends.ts'
import { packDoubles } from '../../../../../math/src/float/splitDouble.ts'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'
import { CAST_STATE_WORDS, ROOT_SECTION, rootWordsLength } from './rowBuffers.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'

/** A double as the GPU holds it: its high word, then its low. */
const double = (x: number) => {
  const words = new Uint32Array(new Float64Array([x]).buffer)
  return [words[1], words[0]]
}
const bits = new Float32Array(1),
  asBits = new Uint32Array(bits.buffer)
const floatOf = (word: number) => ((asBits[0] = word), bits[0])
const bitsOf = (x: number) => ((bits[0] = x), asBits[0])

/** The words of a root's world box as the roots pass writes them (`ROOT_BOX_DOUBLES` doubles, each its high word then its
 *  low), for the bounds `[lo, hi]` (none for `null`): the bounds, then the oriented box of the same bounds along the
 *  world's axes — its centre (doubles 7..9), its half axes (nine singles from double 11). */
export function boxWords(box: number[] | null) {
  const words = new Uint32Array(ROOT_BOX_DOUBLES * 2)
  if (!box) return words
  packDoubles(words, 0, box, 0, 6)
  const centre = [0, 1, 2].map((a) => (box[a]! + box[3 + a]!) / 2)
  packDoubles(words, 14, centre)
  const singles = new Float32Array(words.buffer, ROOT_BOX_AXES * 8, 10)
  for (let c = 0; c < 3; c++) singles[3 * c + c] = (box[3 + c]! - box[c]!) / 2
  return words
}

/** The diff kernel over `ROOTS` placements, run in JavaScript on the shipped text, in a buffer of
 *  words with room for `room` (a growth leaves room past them): its boxes and
 *  words set by `place`, its memory kept from step to step, the records of each step returned. The
 *  box widening is left out (the interpreter rounds nothing to single precision, so a widened box
 *  would differ from its stored one by the last bits): the boxes are dyadic, exact. */
export function diffKernel(roots: number, records = 16, room = roots) {
  const rootBoxes: number[][] = Array.from({ length: roots * ROOT_BOX_DOUBLES }, () => double(0))
  const rootWorlds: number[][] = Array.from({ length: roots * 16 }, () => double(0))
  // The words, the instances' state, the squares of the offsets' distances, the reach, the posed box's
  // six planes (`ROOT_SECTION`), then their count.
  const rootWords = new Array<number>(rootWordsLength(room)).fill(0)
  rootWords[rootWords.length - 1] = roots
  const castState = new Array<number>(roots * CAST_STATE_WORDS).fill(0)
  const castChanges = new Array<number>(CAST_HEADER_WORDS + records * CAST_RECORD_WORDS).fill(0)
  // The arrivals: a bit a placement, `diff.arrivals` saying whether any is set.
  const arrived = new Array<number>(Math.max(1, Math.ceil(roots / 32))).fill(0)
  const diff = { quiet: 0, views: 1, arrivals: 0, pad: 0 }
  // The walk: every placement, or those `ranks` lists (`castDiffList.ts`).
  const params = { rootCount: roots, listed: roots, whole: 1, pad: 0 }
  const ranks: number[] = []
  const text = CAST_DIFF_WGSL.replace(/const BOX_SLACK:f32=[^;]+;/, 'const BOX_SLACK:f32=0.0;')
  const run = shaderRun<{
    castDiff: (id: number[], n: number[]) => void
    castInstanceState: (id: number[], n: number[]) => void
  }>(text, ['castDiff', 'castInstanceState'], {
    ...wgslConstants(text),
    diff,
    params,
    ranks,
    rootBoxes,
    rootWorlds,
    rootWords,
    castState,
    castChanges,
    arrived,
    arrayLength: (pointer: { get: () => unknown[] }) => pointer.get().length,
    atomicAdd: (p: { get: () => number; set: (v: number) => void }, v: number) => {
      const was = p.get()
      p.set(was + v)
      return was
    },
    atomicStore: (p: { set: (v: number) => void }, v: number) => p.set(v),
  })
  /** `arrivals` told to the kernels, a bit a rank. */
  const arrive = (arrivals: readonly number[]) => {
    arrived.fill(0)
    for (const rank of arrivals) arrived[rank >> 5]! |= 1 << (rank & 31)
    diff.arrivals = arrivals.length ? 1 : 0
  }
  /** `entry` a thread an entry of `walk` — every one of `held` placements without one —, as
   *  `castDiff.ts` dispatches it. */
  const walkOver = (
    entry: 'castDiff' | 'castInstanceState',
    held: number,
    walk?: readonly number[],
  ) => {
    params.rootCount = held
    params.whole = walk ? 0 : 1
    params.listed = walk ? walk.length : held
    ranks.length = 0
    if (walk) appendAll(ranks, walk)
    for (let j = 0; j < params.listed; j++) run[entry]([j, 0, 0], [params.listed, 1, 1])
  }
  return {
    /** The diff's memory, `CAST_STATE_WORDS` words a placement; its list; the placements' words. */
    castState,
    castChanges,
    rootWords,
    /** Placement `r`'s world turned to `x` along one of its doubles, its box as it was. */
    world(r: number, x: number) {
      rootWorlds[r * 16 + 12] = double(x)
    },
    /** The placements the words hold (`pagedShadowRootCount`): past them a placement reads no word. */
    count(n: number) {
      rootWords[rootWords.length - 1] = n
    },
    /** A frame's kernels as `castDiff.ts` encodes them, its list emptied first: the diff, then the
     *  state per view, each where `ask` runs it, over `ask.roots` placements or those `ask.walk` lists. */
    frame(ask: {
      diff: boolean
      state: boolean
      quiet: boolean
      roots: number
      views: number
      arrivals: readonly number[]
      walk?: readonly number[]
    }) {
      castChanges.fill(0)
      diff.quiet = ask.quiet ? 1 : 0
      diff.views = ask.views
      arrive(ask.arrivals)
      if (ask.diff) walkOver('castDiff', ask.roots, ask.walk)
      if (ask.state) walkOver('castInstanceState', ask.roots, ask.walk)
    },
    /** Placement `r` at the box `[lo, hi]` (none for `null`) with `word`, its offset stopping at
     *  `disableSq`. */
    place(r: number, box: number[] | null, word = 0, disableSq = 0) {
      const words = boxWords(box)
      for (let k = 0; k < ROOT_BOX_DOUBLES; k++)
        rootBoxes[r * ROOT_BOX_DOUBLES + k] = [words[2 * k]!, words[2 * k + 1]!]
      rootWords[r] = word
      rootWords[ROOT_SECTION.distance * room + r] = bitsOf(disableSq)
    },
    /** The instances' state per view over every placement, `arrivals` the ranks that arrived since
     *  it last ran; returns the state words (`ROOT_SECTION.state`) it wrote for the rootWords. */
    state(arrivals: number[] = []) {
      arrive(arrivals)
      walkOver('castInstanceState', roots)
      return rootWords.slice(ROOT_SECTION.state * room, ROOT_SECTION.state * room + roots)
    },
    /** The offset facts of each record in the list so far, those the instances' state appended
     *  among them: the word bits, the distance's square. */
    listedFacts() {
      const at = (k: number) => CAST_HEADER_WORDS + k * CAST_RECORD_WORDS
      return Array.from({ length: castChanges[0]! }, (_, k) => ({
        offset: castChanges[at(k) + 11],
        disableSq: floatOf(castChanges[at(k) + 15]!),
      }))
    },
    /** One diff, over every placement: the records it appended, each its box and moving flag, and
     *  beside them the offset facts each carries (the word bits, the distance's square); the
     *  header's overflow flag. */
    step(quiet = false, arrivals: number[] = []) {
      castChanges.fill(0)
      diff.quiet = quiet ? 1 : 0
      arrive(arrivals)
      walkOver('castDiff', roots)
      const out = [],
        facts = []
      for (let k = 0; k < Math.min(castChanges[0], records); k++) {
        const at = CAST_HEADER_WORDS + k * CAST_RECORD_WORDS
        const f = (i: number) => floatOf(castChanges[at + i])
        // The half axes lie along the world's: x at word 4, y at 8, z at 12.
        const ex = f(4),
          ey = f(9),
          ez = f(14)
        out.push({
          box: [f(0) - ex, f(1) - ey, f(2) - ez, f(0) + ex, f(1) + ey, f(2) + ez],
          moving: f(3) < 0,
        })
        facts.push({ offset: castChanges[at + 11], disableSq: f(15) })
      }
      return { records: out, facts, overflow: castChanges[1] !== 0 }
    },
  }
}

export const A = [0, 0, 0, 2, 2, 2],
  B = [4, 0, 0, 6, 2, 2]
