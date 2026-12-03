// A cell of the placement tree a shadow view rejects (`traversalWgsl.ts`, `pagedShadowDescentCellOutside`) holds
// no member the view's levels keep (`outsideFrustum`): the shipped text of both, run whole — the
// box in the map's space, a local light's range and near plane, the box cull, the pixel rect, the
// stale rect, the marks of the hierarchical page pyramid, the layers of the cell's class —, over a
// sun's or a local light's view and a page pyramid each level of which holds the union of the level
// below, as the GPU builds it. A member's box is any box inside its cell's (turned, or sharing its
// faces); a member whose box is its cell's, drawn into one layer and asked no receiver cover, is
// kept exactly where its cell is. The cell a member's group is, kept, hands it the layers that draw
// under its box (`pagedShadowDescentGroupDraws`), and the member is tested only where its own class draws in
// one (`pagedShadowDescentMemberTested`): the cell's rule asked of that class alone, which never leaves a
// member the levels keep, and leaves the others at their group (the mutant that tests every member,
// or hands no word, leaves none).

import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../../../math/src/sequence/lists.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { inputs } from '../../../../lighting/shadows/pagedShadow/bitsDigest.fixture.ts'
import { lightView, run } from '../invalidation/boxCullTables.fixture.ts'
import {
  PAGED_SHADOW_PAGE_PRIMARY,
  PAGED_SHADOW_PAGE_SECONDARY,
} from '../../../../lighting/shadows/pagedShadow/prefilteredConstants.ts'
import {
  MOBILITY_CHANNELS_SHIFT,
  MOBILITY_DEFORMS,
  MOBILITY_MOVING,
  MOBILITY_OFFSET_INVALIDATES,
} from '../../../../lighting/shadows/mobilityBits.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'

type Fn = (...a: unknown[]) => unknown
type Draw = ReturnType<typeof inputs>
type Vec = number[]

const NAMES = [
  'pagedShadowDescentCellOutside',
  'pagedShadowDescentCellBall',
  'pagedShadowDescentCellAxes',
  'pagedShadowDescentBox',
  'pagedShadowDescentBoxInMap',
  'pagedShadowDescentNotDrawn',
  'pagedShadowDescentChannelMismatch',
  'pagedShadowDescentMemberClass',
  'pagedShadowDescentGroupDraws',
  'pagedShadowDescentMemberTested',
  'pagedShadowDescentCellDraws',
  'pagedShadowDescentCellBox',
]
const MEMBER = 3,
  CELL = 1,
  MAP = 2

/** A level-0 page's marks, drawn sparse; the pyramid's levels the union of the level below. */
function pyramid(d: Draw, pages: number, bits: readonly number[]) {
  const density = d.pick([0.1, 0.4, 0.9])
  const base = new Map<string, number>()
  const marks = (level: number, x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= pages >> level || y >= pages >> level) return 0
    if (level > 0)
      return (
        marks(level - 1, 2 * x, 2 * y) |
        marks(level - 1, 2 * x + 1, 2 * y) |
        marks(level - 1, 2 * x, 2 * y + 1) |
        marks(level - 1, 2 * x + 1, 2 * y + 1)
      )
    const key = `${x},${y}`
    if (!base.has(key))
      base.set(key, d.random() < density ? bits.reduce((m, b) => m | (d.bool() ? b : 0), 0) : 0)
    return base.get(key)!
  }
  // The gather `pageGatherWgsl.ts` gives: (-,+), (+,+), (+,-), (-,-) at the level's texel.
  return (t: Vec, level: number) => {
    const [x, y] = [t[0]! >> level, t[1]! >> level]
    return [
      marks(level, x, y + 1),
      marks(level, x + 1, y + 1),
      marks(level, x + 1, y),
      marks(level, x, y),
    ]
  }
}

/** A stale rect of a mip of `pages` pages: the whole mip, a part of it, or none. */
function staleRect(d: Draw, pages: number): Vec {
  const k = d.int(0, 5)
  if (k < 3) return [0, 0, pages - 1, pages - 1]
  if (k === 3) return [pages, pages, 0, 0]
  const x = d.int(0, pages - 1),
    y = d.int(0, pages - 1)
  return [
    x,
    y,
    Math.min(pages - 1, x + d.int(0, pages >> 1)),
    Math.min(pages - 1, y + d.int(0, pages >> 1)),
  ]
}

/** A random rotation's columns. */
function rotation(d: Draw): Vec[] {
  const q = d.vec(4, () => d.random() - 0.5)
  const n = Math.hypot(...q)
  const [w, x, y, z] = q.map((v) => v / n) as [number, number, number, number]
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)],
    [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)],
    [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)],
  ]
}

/** A member's box inside the cell `lo`..`hi` (render frame): its centre and half axes. `kind`: a
 *  turned box, or one on the world's axes reaching faces of the cell. */
function memberBox(d: Draw, lo: Vec, hi: Vec, kind: 'turned' | 'aligned') {
  const centre = lo.map((l, i) => l + (hi[i]! - l) * (0.05 + 0.9 * d.random()))
  const room = centre.map((c, i) => Math.min(c - lo[i]!, hi[i]! - c))
  if (kind === 'aligned') {
    const half = room.map((r) => r * (d.bool() ? 1 : d.random()))
    return { centre, axes: half.map((h, i) => [0, 1, 2].map((j) => (i === j ? h : 0))) }
  }
  const r = minOf(room) / 3
  return {
    centre,
    axes: rotation(d).map((column) => column.map((v) => v * r * (0.2 + 0.8 * d.random()))),
  }
}

for (const prefilteredDistant of [false, true]) {
  const program = pagedShadowDescentWgsl({ ...SUNS_LAYOUT, prefilteredDistant })
  const C = wgslConstants(program) as Record<string, number>
  const bits = [
    C.PAGED_SHADOW_PAGE_WANTED!,
    C.PAGED_SHADOW_PAGE_DYNAMIC_STALE!,
    C.PAGED_SHADOW_PAGE_STATIC_STALE!,
    C.PAGED_SHADOW_PAGE_FINE!,
    ...(prefilteredDistant ? [PAGED_SHADOW_PAGE_PRIMARY, PAGED_SHADOW_PAGE_SECONDARY] : []),
  ]

  test(`a cell a view rejects holds no member its levels keep, on the shipped text whole${prefilteredDistant ? ', prefiltered levels' : ''}`, () => {
    const d = inputs(prefilteredDistant ? 15781 : 1578)
    const counts = { kept: 0, rejected: 0, exact: 0, localKept: 0, localRejected: 0, left: 0 }
    for (let k = 0; k < 6000; k++) {
      const light = lightView(d, 1 + (k % 2))
      const directional = light.directional
      const mip = d.int(0, 5)
      const pages = (C.PAGED_SHADOW_LEVEL0_TEXELS! / C.PAGED_SHADOW_PAGE_TEXELS!) >> mip
      const pd = {
        shiftedToMapUv: light.uv,
        lightViewToClip: light.viewToClip,
        originShiftHigh: [0, 0, 0],
        originShiftLow: [0, 0, 0],
        lightKind: directional ? C.LIGHT_KIND_DIRECTIONAL! : C.LIGHT_KIND_DIRECTIONAL! + 1,
        lightRange: 1 + 9 * d.random(),
        uncached: d.random() < 0.2,
        viewSlot: d.pick([0, 4]),
        useCover: d.bool(),
        dynamicDepthCullRange:
          d.random() < 0.7 ? [0, 3e38] : [d.random(), d.random() < 0.5 ? 3e38 : 1],
        prefiltered: prefilteredDistant && d.bool(),
      }
      const kind = d.pick(['equal', 'turned', 'aligned'] as const)
      const exact = kind === 'equal' && d.bool()
      const moving = d.bool()
      const word =
        (moving ? d.pick([MOBILITY_MOVING, MOBILITY_DEFORMS]) : 0) |
        (!exact && d.random() < 0.2 ? MOBILITY_OFFSET_INVALIDATES : 0) |
        (d.pick([1, 2, 5]) << MOBILITY_CHANNELS_SHIFT)
      const viewBits = exact
        ? 0
        : [0, 4, 16, 20].reduce((b, s) => b | (d.random() < 0.15 ? 1 << s : 0), 0)
      if (exact) pd.useCover = false
      const eye = d.vec(3, () => (d.random() - 0.5) * 4)
      const centre = d.vec(3, () => (d.random() - 0.5) * 6)
      const half = d.vec(3, () => 0.02 + 2 * d.random() ** 2)
      const lo = centre.map((c, i) => c - half[i]!),
        hi = centre.map((c, i) => c + half[i]!)
      const rects = [staleRect(d, pages), staleRect(d, pages)]
      const channels = d.pick([7, 7, 1, 6]),
        cover = d.vec(4, () => d.int(0, 0xffff))
      let held = 0
      const f = run(program, NAMES, {
        ...C,
        cutView: { cameraWorld: eye },
        ...{ cellLow: () => lo, cellHigh: () => hi },
        descentView: 0,
        descentViewWord: () => MAP | (mip << 16) | (channels << 19),
        pagedShadowHandleFromId: (id: number) => ({ id, tableOrigin: 0, finestMip: 0 }),
        pagedShadowProjectionOf: (h: unknown) => ({ ...pd, handle: h }),
        pagedShadowMapPrefiltered: () => pd.prefiltered,
        pagedShadowDescentCellClass: () => held,
        treeMember: (m: number) => m,
        opensRoot: () => true,
        drawnAlways: () => false,
        pagedShadowRootCount: () => 8,
        pagedShadowRootWords: () => ({ word, viewBits, disableSq: 0, deformReach: 0 }),
        pagedShadowStaleRectIndex: (_id: number, _mip: number, own: boolean) => (own ? 1 : 0),
        pagedShadowStaleRects: rects,
        pagedShadowTableEntryOf: (_h: unknown, _level: number, page: Vec) => ({ tableXY: page }),
        pagedShadowGatherPageMarks: pyramid(d, pages, bits),
        pagedShadowGatherCover: () => cover,
      }) as Record<string, Fn>
      const box =
        kind === 'equal'
          ? {
              high: f.pagedShadowDescentCellBall!(lo, hi) as Vec,
              axes: f.pagedShadowDescentCellAxes!(lo, hi) as Vec[],
            }
          : (({ centre, axes }) => ({
              high: [...centre.map((c, i) => c + eye[i]!), Math.hypot(...axes.flat())],
              axes,
            }))(memberBox(d, lo, hi, kind))
      const member = f.pagedShadowDescentBox!(pd, box.high, [0, 0, 0], box.axes)
      const kept =
        !f.pagedShadowDescentChannelMismatch!(MEMBER) &&
        (f.pagedShadowDescentBoxInMap!(pd, member) as boolean) &&
        !f.pagedShadowDescentNotDrawn!(MEMBER, { id: MAP }, pd, member)
      // A group holds other members: its class is a union, which keeps whatever one of them keeps.
      held =
        (f.pagedShadowDescentMemberClass!(MEMBER) as number) |
        (exact ? 0 : d.pick([0, 0, C.CELL_DYNAMIC!, C.CELL_TURNED!]))
      const outside = f.pagedShadowDescentCellOutside!(CELL, lo, hi) as boolean
      // The kept group's word, and its member's gate: the cell's rule on the member's own class.
      const tested = f.pagedShadowDescentMemberTested!(
        MEMBER,
        f.pagedShadowDescentGroupDraws!(CELL),
      ) as boolean
      const own = f.pagedShadowDescentMemberClass!(MEMBER)
      const rule = f.pagedShadowDescentCellDraws!(
        { id: MAP },
        pd,
        f.pagedShadowDescentCellBox!(pd, lo, hi),
        own,
      )
      assert.equal(tested, rule, `case ${k}: the member's gate is the cell's rule on its class`)
      if (kept) assert.ok(tested, `case ${k}: a member kept, left at its group`)
      else if (!tested) counts.left++
      if (kept) {
        counts.kept++
        if (!directional) counts.localKept++
        assert.ok(!outside, `case ${k}: a member kept, its cell rejected`)
      } else if (outside) {
        counts.rejected++
        if (!directional) counts.localRejected++
      }
      if (exact) {
        counts.exact++
        assert.equal(outside, !kept, `case ${k}: a member whose box is its cell's`)
      }
    }
    // The law is not empty: members kept and cells rejected, under suns and local lights.
    assert.ok(counts.kept > 300 && counts.rejected > 300, JSON.stringify(counts))
    assert.ok(counts.localKept > 80 && counts.localRejected > 300, JSON.stringify(counts))
    assert.ok(counts.exact > 300, JSON.stringify(counts))
    assert.ok(counts.left > 100, `members left at their group: ${JSON.stringify(counts)}`)
  })
}
