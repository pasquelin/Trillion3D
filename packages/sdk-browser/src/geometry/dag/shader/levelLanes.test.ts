// A level's entry takes `LEVEL_LANES` threads (`levelWgsl.ts`): the lanes of a node it opens test its
// children side by side, each once, and the lane that closes the entry's count posts the run the
// previous pyramid hides, its whole mask, as one thread walking them all did. The camera cut's own
// `levelStep` and `openNode` run over a workgroup of entries — nodes of one to thirty children, a root
// to test, a member, an empty entry —, their children's tests stood in, the lanes in several orders,
// against the same text with every node walked by its first lane as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { DAG_SELECTION_SHADER } from './selectionShader.fixture.ts'
import { LEVEL_LANES } from './levelWgsl.ts'

const ENTRY_TEST = 0x80000000,
  NO_INDEX = 0xffffffff
/** The children of each node the entries open: the culling trees' fan-outs, a node whose lanes
 *  walk two children each, the widest a word's bits hold, and one past it, walked by one lane. */
const CHILDREN = [1, 2, 3, 4, 7, 24, 30, 4, 2]
/** The entries: each node opened, then a root to test, a member of the tree, an empty slot. */
const ENTRIES: number[][] = [
  ...CHILDREN.map((_, node) => [node, 50 + node]),
  [3 | ENTRY_TEST, 70],
  [600, 71],
  [NO_INDEX, 72],
]
/** A child's verdict: held for the post pass (the previous pyramid alone hides it), kept or not. */
const held = (c: number) => (c * 7) % 5 === 1
const kept = (c: number) => c % 3 === 0

type Level = { levelStep(src: number, thread: number, lid: number): void }

/** `code`'s level over the entries, its threads in `order`, `budget` posts the post pass holds: the
 *  children tested, the children kept, the runs posted, the other entries' tests. */
function level(code: string, order: number[], budget = Infinity) {
  const tested: number[] = [],
    accepted: number[] = [],
    posted: number[][] = [],
    dropped: number[][] = [],
    others: string[] = []
  let asked = 0
  const run = shaderRun<Level>(code, ['levelStep'], {
    ...{ work: new Array<number>(8).fill(0), laneHeld: new Array<number>(16).fill(0) },
    ...{ askedRoot: 0, deformReach: 0, hasTree: () => false, reachOf: () => 0 },
    cutView: { nodeCount: 500, cellBase: 500, nodeBudget: 1 << 20 },
    ...{ queueCounter: () => 0, queueGroups: () => 1, queueStartWord: () => 2 },
    ...{ resetGrid: () => {}, passWord: () => 3, queueAfter: () => 0, nodeTotalWord: () => 4 },
    queueHeld: () => ENTRIES.length,
    queueEntry: (_src: number, s: number) => 2 * s,
    flagAt: (i: number) => ENTRIES[i >> 1][i & 1] >>> 0,
    readAsking: (w: number) => w,
    nodeAt: (i: number) => ({ childCount: CHILDREN[i], firstChild: 1000 + 100 * i }),
    testNode: (_dst: number, c: number) => {
      tested.push(c)
      if (kept(c)) accepted.push(c)
      return held(c)
    },
    withinBudget: () => (asked++ < budget ? 1 : 0),
    postNode: (first: number, w: number, mask: number) => void posted.push([first, w, mask >>> 0]),
    testRoot: (_dst: number, w: number) => void others.push(`root ${w}`),
    testMember: (_dst: number, m: number) => void others.push(`member ${m}`),
    testCell: () => void others.push('cell'),
    openCell: () => void others.push('cell'),
  })
  for (const t of order) run.levelStep(1, t, t % 64)
  // What a budget past its cap leaves out: the runs that hold a child, less those posted.
  for (const [node, w] of ENTRIES.slice(0, CHILDREN.length)) {
    const first = 1000 + 100 * node
    const mask = Array.from({ length: CHILDREN[node] }, (_, k) => held(first + k)).reduce(
      (m, h, k) => (h ? m | (1 << k) : m),
      0,
    )
    if (mask && !posted.some((p) => p[0] === first)) dropped.push([first, w, mask >>> 0])
  }
  const sorted = (list: number[]) => [...list].sort((a, b) => a - b)
  return {
    tested: sorted(tested),
    accepted: sorted(accepted),
    posted: [...posted].sort((a, b) => a[0] - b[0]),
    dropped,
    others: [...others].sort(),
  }
}

/** The text that walks every node by its first lane: the descent before its lanes. */
const ONE_LANE = DAG_SELECTION_SHADER.replace(
  'if(node.childCount<=LEVEL_LANE_CHILDREN){',
  'if(false){',
)
const THREADS = Array.from({ length: ENTRIES.length * LEVEL_LANES }, (_, t) => t)
/** The lanes in three orders: as numbered, backwards, and every entry's last lane first. */
const ORDERS = [
  THREADS,
  [...THREADS].reverse(),
  [...THREADS].sort((a, b) => (b % LEVEL_LANES) - (a % LEVEL_LANES) || a - b),
]

test('the lanes test every child once and post the runs one thread posted, in any order', () => {
  assert.notEqual(ONE_LANE, DAG_SELECTION_SHADER, 'the lanes’ path is in the text')
  const before = level(ONE_LANE, THREADS)
  const children = CHILDREN.flatMap((n, node) =>
    Array.from({ length: n }, (_, k) => 1000 + 100 * node + k),
  )
  assert.deepEqual(before.tested, children, 'the walk before: every child once')
  assert.ok(before.posted.length > 3, 'runs held for the post pass')
  for (const order of ORDERS) {
    const is = level(DAG_SELECTION_SHADER, order)
    assert.deepEqual(is.tested, before.tested, 'each child tested once')
    assert.deepEqual(is.accepted, before.accepted, 'the same children kept')
    assert.deepEqual(is.posted, before.posted, 'the same runs, their whole masks')
    assert.deepEqual(
      is.others,
      ['member 100', 'root 70'],
      'a root, a member: their first lane alone',
    )
  }
})

test('a budget past its cap keeps as many runs, of the same ones, the same where they arrive alike', () => {
  const budget = 3
  const before = level(ONE_LANE, THREADS, budget)
  assert.equal(before.posted.length, budget)
  // Lanes numbered in order close each entry in the order one thread an entry reached them.
  assert.deepEqual(level(DAG_SELECTION_SHADER, THREADS, budget), before)
  for (const order of ORDERS) {
    const is = level(DAG_SELECTION_SHADER, order, budget)
    assert.equal(is.posted.length, budget, 'the cap holds as many')
    assert.deepEqual(
      [...is.posted, ...is.dropped].sort((a, b) => a[0] - b[0]),
      [...before.posted, ...before.dropped].sort((a, b) => a[0] - b[0]),
      'from the same runs',
    )
  }
})

test('a queue opens a workgroup every sixteen entries, a list a thread an entry walks every 64', () => {
  const opened: number[] = []
  const run = shaderRun<{ queueAppend(dst: number, first: number, n: number, w: number): void }>(
    DAG_SELECTION_SHADER,
    ['queueAppend'],
    {
      ...{ work: new Array<number>(8).fill(0), cutView: { nodeCount: 500, cellBase: 500 } },
      ...{ queueCounter: () => 0, queueGroups: () => 1, queueAfter: () => 0 },
      ...{ queueEntries: () => 1000, nodeTotalWord: () => 4, cutPass: () => 0 },
      ...{ withinBudget: (_t: number, _c: number, n: number) => n, hasTree: () => false },
      ...{ setFlag: () => {}, openSlice: (_g: number, slice: number) => void opened.push(slice) },
    },
  )
  for (let k = 0; k < 40; k++) run.queueAppend(1, k, 1, 9)
  assert.deepEqual(opened, [0, 1, 2], 'ceil(40 / (64 / 4)) groups')
  assert.equal(64 / LEVEL_LANES, 16)
})
