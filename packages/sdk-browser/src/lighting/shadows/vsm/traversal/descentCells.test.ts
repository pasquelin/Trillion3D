// A cell of the placement tree is visited by a shadow view only where a page it draws can need one of
// its members (`traversalWgsl.ts`, `vsmDescentCellDraws`): the cell's box asks the pages of each layer
// one of its members may draw into, by its class (`vsmDescentMemberClass`, a group's the union of its
// members', a cell's of its groups'), as the reference tests a chunk of its instance hierarchy
// against the view's uncached pages, its static chunks apart (`NaniteInstanceHierarchyCulling.usf`,
// 118-125 and 184-199). The box of a member lies in its cell's, and the page test only keeps more of a
// larger box (`descentDrawn.test.ts`): here the cell's box is the member's, and what is proved is the
// class — a member the levels keep is never in a cell this rejects.

import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../../../math/src/sequence/random.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import {
  MOBILITY_CHANNELS_SHIFT,
  MOBILITY_DEFORMS,
  MOBILITY_MOVING,
  MOBILITY_OFFSET_INVALIDATES,
  MOBILITY_SHADOWLESS,
} from '../../mobilityBits.ts'
import { vsmDescentWgsl } from './traversalWgsl.ts'
import { SUNS_LAYOUT } from '../layout.fixture.ts'
import { placementTreeShape } from '../../../../geometry/dag/placement/placementTree.ts'
import { packPlacementTree } from '../../../../geometry/dag/placement/placementTreePack.ts'
import { DAG_NODE_FLOATS } from '../../../../geometry/dag/types.ts'
import {
  NODE_CHILD_COUNT,
  NODE_FIRST_CHILD,
  NODE_KIND,
} from '../../../../geometry/dag/nodeLayout.ts'
import { TREE_GROUP } from '../../../../geometry/dag/placement/placementTree.ts'

type Descent = {
  vsmDescentMemberClass(k: number): number
  vsmDescentCellDraws(...a: unknown[]): boolean
  vsmDescentNotDrawn(...a: unknown[]): boolean
  vsmDescentChannelMismatch(w: number): boolean
}

const PROGRAMS = [false, true].map((prefilteredDistant) =>
  vsmDescentWgsl({ ...SUNS_LAYOUT, prefilteredDistant }),
)
const C = wgslConstants(PROGRAMS[0]!)

/** A member's state and a map's, and which pages of it are to draw. */
type Case = {
  word: number
  viewBits: number
  gate: 'open' | 'closed' | 'always' | 'unheld'
  pd: { uncached: boolean; viewSlot: number; useCover: boolean; dynamicDepthCullRange: number[] }
  /** Whether the map is a level of a prefiltered distant shadow (its program's alone). */
  prefiltered: boolean
  channels: number
  /** Whether a page is to draw under the box: by the rect asked (the static layer's, the dynamic
   *  layer's, both), the marks asked and the cover. */
  pages: (rect: string, marks: number, cover: boolean) => boolean
}

const MEMBER = 3,
  COUNT = 8

/** The program's functions over case `c`: member `MEMBER` of the tree is placement `MEMBER`. */
function run(program: string, c: Case) {
  return shaderRun<Descent>(
    program,
    [
      'vsmDescentMemberClass',
      'vsmDescentCellDraws',
      'vsmDescentNotDrawn',
      'vsmDescentChannelMismatch',
    ],
    {
      ...C,
      treeMember: (k: number) => (c.gate === 'unheld' ? COUNT + k : k),
      opensRoot: () => c.gate !== 'closed',
      drawnAlways: () => c.gate === 'always',
      descentMip: () => 2,
      descentChannels: () => c.channels,
      // The running view's word: its mip and its light's channels (\`descentViewWord\`).
      descentView: 0,
      descentViewWord: () => (c.channels << 19) | (2 << 16),
      vsmMapPrefiltered: () => c.prefiltered,
      vsmRootCount: () => COUNT,
      vsmRootWords: (w: number) =>
        w < COUNT
          ? { word: c.word, viewBits: c.viewBits, disableSq: 0, deformReach: 0 }
          : { word: 0, viewBits: 0, disableSq: 0, deformReach: 3e38 },
      vsmMipPixels: () => [0, 0, 0, 0],
      vsmClipToStaleRect: (
        _pixels: unknown,
        _h: unknown,
        _mip: number,
        own: boolean,
        both: boolean,
      ) => (both ? [2, 0, 0, 0] : [own ? 1 : 0, 0, 0, 0]),
      vsmTouchesMappedPixels: (
        _h: unknown,
        _mip: number,
        rect: number[],
        marks: number,
        _fine: boolean,
        cover: boolean,
      ) => c.pages(['dynamic', 'static', 'both'][rect[0]!]!, marks, cover),
    },
  )
}

/** Whether the levels keep member `MEMBER` in case `c`'s view: in a light's channel and drawn. */
function memberKept(program: string, c: Case) {
  const f = run(program, c)
  if (c.gate !== 'open') return false
  const pd = { ...c.pd }
  const box = { cull: { clipLow: [0, 0, 0.5], clipHigh: [0, 0, 0.9] } }
  return !f.vsmDescentChannelMismatch(MEMBER) && !f.vsmDescentNotDrawn(MEMBER, { id: 5 }, pd, box)
}

/** Whether a cell of class `held` keeps its place in case `c`'s view. */
function cellKept(program: string, c: Case, held: number) {
  const box = { cull: { clipLow: [0, 0, 0.5], clipHigh: [0, 0, 0.9] } }
  return run(program, c).vsmDescentCellDraws({ id: 5 }, { ...c.pd }, box, held)
}

/** A random case: a member's mobility, its views' cache state, the gate its group reads, a map
 *  and its pages to draw (the cover only ever narrows them). */
function randomCase(random: () => number): Case {
  const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)]!
  const bit = (value: number) => (random() < 0.5 ? value : 0)
  const word =
    bit(MOBILITY_MOVING) |
    bit(MOBILITY_DEFORMS) |
    bit(MOBILITY_OFFSET_INVALIDATES) |
    (random() < 0.15 ? MOBILITY_SHADOWLESS : 0) |
    (pick([0, 1, 5, 6]) << MOBILITY_CHANNELS_SHIFT)
  const viewSlot = pick([0, 5])
  const other = viewSlot === 0 ? 3 : 0
  const viewBits =
    bit(1 << viewSlot) | bit(1 << other) | bit(1 << (16 + viewSlot)) | bit(1 << (16 + other))
  const answers = new Map<string, boolean>()
  const pages = (rect: string, marks: number, cover: boolean): boolean => {
    const key = `${rect}:${marks}`
    if (!answers.has(key)) answers.set(key, random() < 0.4)
    if (!cover) return answers.get(key)!
    const covered = `${key}:cover`
    if (!answers.has(covered)) answers.set(covered, answers.get(key)! && random() < 0.5)
    return answers.get(covered)!
  }
  return {
    word,
    viewBits,
    gate: random() < 0.85 ? 'open' : pick(['closed', 'always', 'unheld'] as const),
    pd: {
      uncached: random() < 0.25,
      viewSlot,
      useCover: random() < 0.5,
      dynamicDepthCullRange:
        random() < 0.8
          ? [0, 3e38]
          : pick([
              [0.95, 3e38],
              [0, 0.4],
            ]),
    },
    prefiltered: random() < 0.5,
    channels: pick([1, 2, 7]),
    pages,
  }
}

test('a cell keeps every member the levels keep: its class asks the pages of each layer one may draw into', () => {
  const random = mulberry32(1578)
  for (const program of PROGRAMS) {
    let kept = 0,
      cellsRejected = 0
    for (let k = 0; k < 6000; k++) {
      const c = randomCase(random)
      const own = run(program, c).vsmDescentMemberClass(MEMBER)
      // A group holds other members: its class is the union, which keeps whatever one of them keeps.
      const other = run(program, randomCase(random)).vsmDescentMemberClass(MEMBER)
      if (!cellKept(program, c, own)) cellsRejected++
      if (!memberKept(program, c)) continue
      kept++
      assert.ok(cellKept(program, c, own), `member kept, its cell rejected: ${JSON.stringify(c)}`)
      assert.ok(cellKept(program, c, own | other), 'member kept, the union of its group rejected')
    }
    // The law is not empty: members are kept, and cells are rejected.
    assert.ok(kept > 300, `${kept} members kept`)
    assert.ok(cellsRejected > 300, `${cellsRejected} cells rejected`)
  }
})

test('a still cell asks the static layer’s stale pages alone, over any receiver; a class untested is kept', () => {
  const program = PROGRAMS[0]!
  const pd = { uncached: false, viewSlot: 0, useCover: true, dynamicDepthCullRange: [0, 3e38] }
  const base: Case = {
    word: 0,
    viewBits: 0,
    gate: 'open',
    pd,
    prefiltered: false,
    channels: 1,
    pages: () => false,
  }
  const f = run(program, base)
  const still = f.vsmDescentMemberClass(MEMBER)
  assert.equal(still & C.CELL_STATIC!, C.CELL_STATIC, 'a still member draws into the static layer')
  assert.equal(still & (C.CELL_DYNAMIC! | C.CELL_TURNED!), 0, 'and into it alone')
  const dynamicOnly = (rect: string, marks: number) =>
    rect === 'dynamic' && marks === C.VSM_PAGE_DYNAMIC_STALE
  const staticOnly = (rect: string, marks: number, cover: boolean) =>
    rect === 'static' && marks === C.VSM_PAGE_STATIC_STALE && !cover
  assert.equal(cellKept(program, { ...base, pages: dynamicOnly }, still), false)
  assert.equal(cellKept(program, { ...base, pages: staticOnly }, still), true)
  // A moving member: the dynamic layer, its receiver cover left to the member's own test.
  const moving = run(program, { ...base, word: MOBILITY_MOVING }).vsmDescentMemberClass(MEMBER)
  assert.equal(moving & C.CELL_STATIC!, 0)
  const uncovered = (rect: string, marks: number, cover: boolean) =>
    dynamicOnly(rect, marks) && !cover
  assert.equal(cellKept(program, { ...base, pages: uncovered }, moving), true)
  // An uncached map draws every member into its dynamic layer, a still one too.
  assert.equal(
    cellKept(program, { ...base, pd: { ...pd, uncached: true }, pages: uncovered }, still),
    true,
  )
  // A light none of the cell's casters shares a channel with; a member the words do not hold.
  assert.equal(cellKept(program, { ...base, channels: 2, pages: staticOnly }, still), false)
  assert.equal(cellKept(program, base, C.CELL_UNTESTED!), true)
  assert.equal(
    run(program, { ...base, gate: 'unheld' }).vsmDescentMemberClass(MEMBER),
    C.CELL_UNTESTED,
  )
  // A member that casts none, or that its group's level never tests, adds nothing.
  assert.equal(
    run(program, { ...base, word: MOBILITY_SHADOWLESS }).vsmDescentMemberClass(MEMBER),
    0,
  )
  assert.equal(run(program, { ...base, gate: 'always' }).vsmDescentMemberClass(MEMBER), 0)
  assert.equal(cellKept(program, { ...base, pages: () => true }, 0), false, 'an empty cell')
})

test('the walk down the tree reaches the groups under each cell, and every group from the top', () => {
  const program = PROGRAMS[0]!
  for (const members of [65, 4096, 4097, 300_000]) {
    const tree = placementTreeShape({ members, worlds: members }, 0)!
    tree.count = members
    packPlacementTree({ mark: new Uint32Array(members), worldSources: [] }, tree)
    const ints = new Uint32Array(tree.nodes.buffer)
    const word = (n: number, k: number) => ints[n * DAG_NODE_FLOATS + k]!
    const { vsmTreeGroupsUnder } = shaderRun<{
      vsmTreeGroupsUnder(a: number, b: number): number[]
    }>(program, ['vsmTreeGroupsUnder'], { ...C, treeWord: word })
    // The groups under node `t`, as `openCell` opens them level by level.
    const groupsUnder = (t: number): number[] =>
      word(t, NODE_KIND) === TREE_GROUP
        ? [t]
        : Array.from({ length: word(t, NODE_CHILD_COUNT) }, (_, k) =>
            groupsUnder(word(t, NODE_FIRST_CHILD) + k),
          ).flat()
    const groups = tree.levels.at(-1)!
    assert.deepEqual(vsmTreeGroupsUnder(0, tree.levels[0]!.count - 1), [
      groups.base,
      groups.base + groups.count,
    ])
    for (let t = 0; t < groups.base; t++) {
      const under = groupsUnder(t)
      assert.deepEqual(vsmTreeGroupsUnder(t, t), [under[0], under.at(-1)! + 1], `cell ${t}`)
      assert.equal(under.length, under.at(-1)! + 1 - under[0]!, `cell ${t}: its groups run on`)
    }
  }
})

test('the classes kernels make each node of the tree the union of its members’, and none in a frame with no view', () => {
  const program = PROGRAMS[0]!
  const random = mulberry32(15780)
  for (const members of [70, 4097]) {
    const tree = placementTreeShape({ members, worlds: members }, 0)!
    tree.count = members
    packPlacementTree({ mark: new Uint32Array(members), worldSources: [] }, tree)
    const ints = new Uint32Array(tree.nodes.buffer)
    const word = (n: number, k: number) => ints[n * DAG_NODE_FLOATS + k]!
    const groups = tree.levels.at(-1)!
    const classOf = Array.from({ length: members }, () => 1 << Math.floor(random() * 12))
    const union = (t: number): number => {
      const first = word(t, NODE_FIRST_CHILD),
        count = word(t, NODE_CHILD_COUNT)
      let held = 0
      for (let k = first; k < first + count; k++)
        held |= word(t, NODE_KIND) === TREE_GROUP ? classOf[k]! : union(k)
      return held
    }
    for (const views of [1, 0]) {
      const work = new Uint32Array(1 + groups.base + groups.count).fill(0xdead)
      work[0] = 0
      // A workgroup's lanes run last to first, so that its first lane reads what every lane wrote
      // before the barrier, as the device's does.
      const dispatch = (entry: string, count: number) => {
        for (let g = 0; g < count; g++) {
          const kernel = shaderRun<
            Record<string, (at: number[], n: number[], lane: number) => void>
          >(program, [entry], {
            ...C,
            ...{ work, classHeld: 0, classViews: views, classBase: () => 0 },
            ...{ cutView: { treeTop: tree.levels[0]!.count }, treeWord: word },
            vsmDescentMemberClass: (k: number) => classOf[k],
            descentViews: () => views,
            workgroupBarrier: () => {},
            workgroupUniformLoad: (p: { get(): number }) => p.get(),
          })
          for (let lane = 63; lane >= 0; lane--) kernel[entry]!([g, 0, 0], [count, 1, 1], lane)
        }
      }
      dispatch('vsmDescentGroupClasses', groups.count)
      dispatch('vsmDescentCellClasses', Math.max(1, groups.base))
      if (!views) {
        assert.ok(
          work.every((w, i) => w === (i ? 0xdead : 0)),
          'no view: no class made',
        )
        continue
      }
      assert.equal(work[0], 1, 'the classes are made')
      for (let t = 0; t < groups.base + groups.count; t++)
        assert.equal(work[1 + t], union(t), `node ${t} of ${members} members`)
    }
  }
})
