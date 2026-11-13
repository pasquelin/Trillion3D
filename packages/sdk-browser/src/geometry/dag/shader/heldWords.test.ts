// A level's thread holds the words of `work` no kernel of a level writes — the running pass and
// where the level it fills starts (`heldWordsWgsl.ts`) — once, past its guard: every append lands
// where the read put it, every box reads the same pass, bit for bit, with fewer atomic reads. The
// camera cut's own `levelStep`, `queueAppend` and `cutPass` run over a level of entries, each opening
// its node's children (`openNode` stood in: the pass read as a box reads it, a child appended), against
// the same text with the held reads taken out — the descent as it was.
// Mutants, each red here: the start held from the slot the level fills (`heldAfter=queueAfter(dst)`:
// the second entry's children land behind the first's count, not the level's); the pass held as the
// main pass's (`heldPass=CUT_MAIN`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { DAG_SELECTION_SHADER } from './selectionShader.fixture.ts'
import { COUNTER } from './floorWgsl.ts'
import { LEVEL_LANES } from './levelWgsl.ts'

/** The level read (slot 1, three entries from rank 4) and the slot it fills (2); its pass, the post's. */
const SRC = 1,
  DST = 2,
  START = 4,
  ENTRIES = 3,
  CUT_POST = 1

const HELD_AFTER = 'if(heldDst==dst){return heldAfter;}'
const HELD_PASS = 'if(heldPass!=NO_INDEX){return heldPass;}'

type Kernel = {
  levelStep(src: number, thread: number, lid: number): void
  queueAppend(dst: number, first: number, count: number, w: number): void
  cutPass(): number
}

/** `code`'s level over the fixture's entries, then an append to another slot (the post pass's, which
 *  a kernel of no level makes): the words and flags it leaves, the passes its boxes read, and its
 *  atomic reads. */
function level(code: string) {
  const work = new Array<number>(32).fill(0)
  work[COUNTER.queueStart + SRC] = START
  work[COUNTER.queue + SRC] = ENTRIES
  work[COUNTER.queueStart] = 1
  work[COUNTER.queue] = 2
  work[COUNTER.pass] = CUT_POST
  // The flags buffer's words, u32 as the device holds them: each entry its node, then its placement.
  const flags = new Uint32Array(64)
  for (let s = 0; s < ENTRIES; s++) flags.set([10 + s, 40 + s], 2 * (START + s))
  const passes: number[] = []
  let loads = 0
  const run: Kernel = shaderRun<Kernel>(code, ['levelStep', 'queueAppend', 'cutPass'], {
    ...{ work, askedRoot: 0, counterBase: () => 0, hasTree: () => false, openSlice: () => {} },
    cutView: { nodeCount: 1000, cellBase: 1000, nodeBudget: 1 << 20, queueCap: 2 * 64 },
    flagAt: (i: number) => flags[i],
    setFlag: (i: number, v: number) => void (flags[i] = v >>> 0),
    readAsking: (w: number) => w,
    atomicLoad: (p: { get: () => number }) => (loads++, p.get()),
    ...{ testRoot: () => {}, testMember: () => {}, testCell: () => {}, openCell: () => {} },
    openNode: (dst: number, index: number, w: number) => {
      for (let c = 0; c < 3; c++) {
        passes.push(run.cutPass())
        run.queueAppend(dst, 100 + 4 * index + c, 1, w)
      }
    },
  })
  // Each entry's first lane (`LEVEL_LANES` threads an entry), the opening stood in.
  for (let s = 0; s <= ENTRIES; s++) run.levelStep(SRC, s * LEVEL_LANES, (s * LEVEL_LANES) % 64)
  run.queueAppend(0, 900, 2, 7)
  return { work, flags, passes, loads }
}

test('a level that holds its pass and its start appends and judges as one that reads them, bit for bit', () => {
  const before = DAG_SELECTION_SHADER.replace(HELD_AFTER, '').replace(HELD_PASS, '')
  assert.equal(before.includes(HELD_AFTER) || before.includes(HELD_PASS), false)
  assert.ok(DAG_SELECTION_SHADER.includes(HELD_AFTER) && DAG_SELECTION_SHADER.includes(HELD_PASS))
  const was = level(before),
    is = level(DAG_SELECTION_SHADER)
  assert.deepEqual(is.flags, was.flags, 'every entry where it was')
  assert.deepEqual(is.work, was.work, 'every counter as it was')
  assert.deepEqual(is.passes, was.passes, 'the pass each box reads')
  assert.deepEqual(is.passes, new Array(3 * ENTRIES).fill(CUT_POST))
  // The nine children behind slot 1's entries (rank 7 on), two words each; the post append behind
  // slot 2's, held by nobody.
  assert.equal(is.flags[2 * (START + ENTRIES)], 100 + 4 * 10)
  assert.equal(is.work[COUNTER.queue + DST], 3 * ENTRIES)
  assert.ok(is.loads < was.loads, `${is.loads} atomic reads, ${was.loads} before`)
})
