// A cell of the placement tree is visited by a shadow view only where a page it draws can need one of
// its members (`traversalWgsl.ts`, `pagedShadowDescentCellDraws`): the cell's box asks the pages of each layer
// one of its members may draw into, by its class (`pagedShadowDescentMemberClass`, a group's the union of its
// members', a cell's of its groups'), as the reference tests a chunk of its instance hierarchy
// against the view's uncached pages, its static chunks apart. The box of a member lies in its cell's,
// and the page test only keeps more of a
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
} from '../../../../lighting/shadows/mobilityBits.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'

type Descent = {
  pagedShadowDescentMemberClass(k: number): number
  pagedShadowDescentCellDraws(...a: unknown[]): boolean
  pagedShadowDescentNotDrawn(...a: unknown[]): boolean
  pagedShadowDescentChannelMismatch(w: number): boolean
}

const PROGRAMS = [false, true].map((prefilteredDistant) =>
  pagedShadowDescentWgsl({ ...SUNS_LAYOUT, prefilteredDistant }),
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
      'pagedShadowDescentMemberClass',
      'pagedShadowDescentCellDraws',
      'pagedShadowDescentNotDrawn',
      'pagedShadowDescentChannelMismatch',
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
      pagedShadowMapPrefiltered: () => c.prefiltered,
      pagedShadowRootCount: () => COUNT,
      pagedShadowRootWords: (w: number) =>
        w < COUNT
          ? { word: c.word, viewBits: c.viewBits, disableSq: 0, deformReach: 0 }
          : { word: 0, viewBits: 0, disableSq: 0, deformReach: 3e38 },
      pagedShadowMipPixels: () => [0, 0, 0, 0],
      pagedShadowClipToStaleRect: (
        _pixels: unknown,
        _h: unknown,
        _mip: number,
        own: boolean,
        both: boolean,
      ) => (both ? [2, 0, 0, 0] : [own ? 1 : 0, 0, 0, 0]),
      pagedShadowTouchesMappedPixels: (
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
  return !f.pagedShadowDescentChannelMismatch(MEMBER) && !f.pagedShadowDescentNotDrawn(MEMBER, { id: 5 }, pd, box)
}

/** Whether a cell of class `held` keeps its place in case `c`'s view. */
function cellKept(program: string, c: Case, held: number) {
  const box = { cull: { clipLow: [0, 0, 0.5], clipHigh: [0, 0, 0.9] } }
  return run(program, c).pagedShadowDescentCellDraws({ id: 5 }, { ...c.pd }, box, held)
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
      const own = run(program, c).pagedShadowDescentMemberClass(MEMBER)
      // A group holds other members: its class is the union, which keeps whatever one of them keeps.
      const other = run(program, randomCase(random)).pagedShadowDescentMemberClass(MEMBER)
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
  const still = f.pagedShadowDescentMemberClass(MEMBER)
  assert.equal(still & C.CELL_STATIC!, C.CELL_STATIC, 'a still member draws into the static layer')
  assert.equal(still & (C.CELL_DYNAMIC! | C.CELL_TURNED!), 0, 'and into it alone')
  const dynamicOnly = (rect: string, marks: number) =>
    rect === 'dynamic' && marks === C.PAGED_SHADOW_PAGE_DYNAMIC_STALE
  const staticOnly = (rect: string, marks: number, cover: boolean) =>
    rect === 'static' && marks === C.PAGED_SHADOW_PAGE_STATIC_STALE && !cover
  assert.equal(cellKept(program, { ...base, pages: dynamicOnly }, still), false)
  assert.equal(cellKept(program, { ...base, pages: staticOnly }, still), true)
  // A moving member: the dynamic layer, its receiver cover left to the member's own test.
  const moving = run(program, { ...base, word: MOBILITY_MOVING }).pagedShadowDescentMemberClass(MEMBER)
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
    run(program, { ...base, gate: 'unheld' }).pagedShadowDescentMemberClass(MEMBER),
    C.CELL_UNTESTED,
  )
  // A member that casts none, or that its group's level never tests, adds nothing.
  assert.equal(
    run(program, { ...base, word: MOBILITY_SHADOWLESS }).pagedShadowDescentMemberClass(MEMBER),
    0,
  )
  assert.equal(run(program, { ...base, gate: 'always' }).pagedShadowDescentMemberClass(MEMBER), 0)
  assert.equal(cellKept(program, { ...base, pages: () => true }, 0), false, 'an empty cell')
})
