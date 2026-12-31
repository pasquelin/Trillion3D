// The boxes of the blocks of eight members of the placement tree: written by the culling (`joinBlocks`, sceneCullWgsl.ts), read by a ray's walk of a group
// (`stBlockEntry`), the two shipped programs run in JavaScript over one table. A ray meets what it met member by member, and reads fewer of them.
// Mutants, each red: a member left out of the join; a placement no ray culls held out of it; an unknown box joined as a point; a step past the block's end.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { NODE_FIRST_CHILD, NODE_KIND, TREE_RAY_COUNT } from '../../../geometry/dag/nodeLayout.ts'
import { TREE_GROUP } from '../../../geometry/dag/placement/placementTree.ts'
import { TREE_BLOCK } from '../../../geometry/dag/tree/treeWalkWgsl.ts'
import { SCENE_BLOCK_ENTRY, SCENE_CULL_ENTRY, SCENE_CULL_WGSL } from './sceneCullWgsl.ts'
import {
  SCENE_BLOCKS_HEAD,
  SCENE_BLOCK_WORDS,
  SCENE_CULL_MOVED,
  SCENE_CULL_UNDRAWN,
  SCENE_CULL_WORDS,
} from './sceneTraceWgsl.ts'
import { SCENE_BLOCKS_PROBE, SCENE_TRACE_PROBE } from './sceneTraceProbe.fixture.ts'
import { WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'

type Hit = { distance: number; placement: number; hit: boolean }
/** A placement of the table: its culling word and its box, none known where it has none. */
type Member = { word?: number; low?: number[]; high?: number[] }

/** The table of `members` in one group of the tree, their order that of the table but where `order` says, its blocks joined by the shipped kernel; and a ray's walk over it. */
function tableOf(members: Member[], order = members.map((_, k) => k)) {
  const blocks = Math.ceil(order.length / TREE_BLOCK),
    blockWord = SCENE_CULL_WORDS * members.length + SCENE_BLOCKS_HEAD
  const table = new Uint32Array(blockWord + SCENE_BLOCK_WORDS * blocks),
    floats = new Float32Array(table.buffer)
  const stParams = {
    ...{ eyeXY: [0, 0, 0, 0], eyeZ: [0, 0], treeRoot: 0, worlds: 0, cullWord: 0 },
    ...{ placements: members.length, blockWord, blocks },
  }
  let read = 0
  const treeMember = (k: number) => (read++, order[k] ?? NO_INDEX)
  const kernel = shaderRun<Record<string, (g: number[], n: number[]) => void>>(
    SCENE_CULL_WGSL,
    [SCENE_CULL_ENTRY, SCENE_BLOCK_ENTRY],
    {
      ...{ stParams, stCulled: table, treeMember },
      scCulled: (w: number) => {
        const { word = 0, low = [0, 0, 0], high = [0, 0, 0] } = members[w]!
        return { word, low: vec(low), high: vec(high) }
      },
    },
  )
  const run = (entry: string, groups: number) => {
    for (let lane = 0; lane < groups * WORKGROUP_THREADS; lane++)
      kernel[entry]!([lane, 0, 0], [groups, 1, 1])
  }
  /** The culling of an image, then its blocks joined over a list of rays of `groups` workgroups: none where it lists no ray. */
  const image = (groups: number) => {
    run(SCENE_CULL_ENTRY, Math.ceil(members.length / WORKGROUP_THREADS))
    run(SCENE_BLOCK_ENTRY, groups)
  }
  image(1)
  const trace = (direction: number[], flags = 0) => {
    const entered: number[] = []
    read = 0
    const run = shaderRun<{ stTrace(ray: object): Hit }>(SCENE_BLOCKS_PROBE, ['stTrace'], {
      stParams,
      stTable: table,
      doubleAsSingle: () => 0,
      treeWord: (_n: number, word: number) =>
        ({ [TREE_RAY_COUNT]: order.length, [NODE_FIRST_CHILD]: 0, [NODE_KIND]: TREE_GROUP })[
          word
        ] ?? 0,
      treeLow: () => [-1e3, -1e3, -1e3],
      treeHigh: () => [1e3, 1e3, 1e3],
      treeMember,
      // Solid to its middle: a hit bounds what is met after it.
      stEnter: (w: number, best: Hit) => {
        entered.push(w)
        const { low, high } = members[w]!
        const at = low ? Math.hypot(...low.map((l, a) => (l + high![a]!) / 2)) : Infinity
        return at < best.distance ? { ...best, distance: at, placement: w } : best
      },
    })
    const { distance, placement } = run.stTrace({
      ...{ origin: [0, 0, 0], direction, tMin: 0, tMax: 1e4, flags },
    })
    return { hit: [distance, placement], entered, read }
  }
  return {
    trace,
    image,
    box: (b: number) => [...floats.subarray(blockWord + 6 * b, blockWord + 6 * b + 6)],
  }
}

/** `v` read as a vector of the shaders. */
const vec = ([x, y, z]: number[]) => ({ x, y, z })

/** A cube of half side a half round `at`. */
const cube = (at: number[]): Member => ({
  low: at.map((v) => v - 0.5),
  high: at.map((v) => v + 0.5),
})

test('a block’s box is round every member a ray may meet, none where it holds none, every ray’s where a box is not known', () => {
  const beside = (word: number) => ({ ...cube([900, 0, 0]), word })
  const { box } = tableOf([
    ...[cube([1, 2, 3]), beside(SCENE_CULL_UNDRAWN)],
    // Left out of the image's rays, a ray that asks meets it: held.
    { ...cube([1, 8, 3]), word: 1 | SCENE_CULL_MOVED },
    ...Array.from({ length: 4 }, () => beside(SCENE_CULL_UNDRAWN)),
    cube([5, 0, 3]),
    ...Array.from({ length: 8 }, () => beside(SCENE_CULL_UNDRAWN)),
    ...[cube([1, 2, 3]), {}],
  ])
  assert.deepEqual(box(0), [0.5, -0.5, 2.5, 5.5, 8.5, 3.5])
  assert.ok(box(1)[0]! > box(1)[3]!, 'no box')
  assert.deepEqual(box(2), [0, 0, 0, 0, 0, 0])
})

test('a ray meets what it met member by member, over fewer of them', () => {
  let state = 1
  const random = () => (state = (state * 48271) % 0x7fffffff) / 0x7fffffff
  // Eight clusters of members, some parked or left out, one with no box known; the last block is not full.
  const members = Array.from({ length: 61 }, (_, k): Member => {
    const angle = (k >> 3) * 0.8,
      radius = 10 + 30 * random()
    const place = [Math.cos(angle), Math.sin(angle), 0.02].map((v) => v * radius + random() - 0.5)
    return k === 29 ? {} : { ...cube(place), word: k % 7 === 3 ? 1 + (k % 2) : 0 }
  })
  const { trace, image } = tableOf(members)
  let hits = 0,
    read = 0,
    before = 0
  for (let k = 0; k < 200; k++) {
    const angle = k * 0.0314
    const direction = [Math.cos(angle), Math.sin(angle), 0.02 * random()]
    image(0)
    const one = trace(direction)
    image(1)
    const blocks = trace(direction)
    assert.deepEqual([blocks.hit, blocks.entered], [one.hit, one.entered], `ray ${k}`)
    hits += Number(blocks.entered.length > 1)
    read += blocks.read
    before += one.read
  }
  assert.ok(hits > 20, `${hits} rays met something`)
  assert.equal(before, 200 * 61)
  assert.ok(read < before / 2, `${read} members read of ${before}`)
})

// Mutants, each red: the word before the boxes left as the last image wrote it; the walk that does not read it.
test('an image that joins no block reads none of an earlier image’s, whatever moved since', () => {
  const members = Array.from({ length: 16 }, (_, k) => cube([10 + k, 0, 0]))
  const { trace, image } = tableOf(members)
  const at = (axis: number[]) => trace(axis).hit[1]
  image(1)
  assert.deepEqual([at([1, 0, 0]), at([0, 1, 0])], [0, NO_INDEX], 'the mirror in the image')
  // The mirror leaves, or the sun goes out: no ray listed for them, and the last member moves meanwhile.
  members[0] = cube([0, 5, 0])
  image(0)
  assert.deepEqual([at([1, 0, 0]), at([0, 1, 0])], [1, 0], 'the mirror out of the image')
  assert.equal(trace([1, 0, 0]).read, 16, 'one by one')
  // It comes back, after another move.
  members[0] = cube([0, 0, 5])
  image(1)
  assert.deepEqual([at([0, 1, 0]), at([0, 0, 1])], [NO_INDEX, 0], 'the mirror back')
  assert.ok(trace([0, 1, 0]).read < 16, 'by blocks')
})

// Mutant: a lane that joins one block alone, whatever the width of the list.
test('every block is joined, over a list of rays as narrow or as wide as may be', () => {
  const { box, image } = tableOf(Array.from({ length: 1040 }, (_, k) => cube([k, 0, 0])))
  const boxes = () => Array.from({ length: 130 }, (_, b) => box(b))
  const joined = Array.from({ length: 130 }, (_, b) =>
    [8 * b, 0, 0, 8 * b + 7, 0, 0].map((v, a) => (a < 3 ? v - 0.5 : v + 0.5)),
  )
  for (const groups of [1, 2, 7]) {
    image(groups)
    assert.deepEqual(boxes(), joined, `${groups}`)
  }
})

test('a program that does not ask for the blocks walks member by member, a block past any limit where it holds nothing', () => {
  assert.doesNotMatch(SCENE_TRACE_PROBE, /stBlockEntry/)
  assert.equal(SCENE_BLOCKS_PROBE.match(/return 2\.0\*limit\+1\.0;/g)?.length, 3)
})
