// The blades' shadows' maths (`shadowWgsl.ts`, its twin `shadow.ts`): the shipped text run on the
// processor (`shaderRun`) answers as the twin; a page takes the blades in the layer its level asks,
// none past the last level; the box a slab of a page's strip lists holds every root whose blade may
// reach the page; a triangle covers the texels whose centres it holds, its depth between its
// corners'.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { bladeShadowLevels } from './shadowLevels.ts'
import {
  bladeShadowDrawnLayer,
  bladeShadowCover,
  bladeShadowDet,
  bladeShadowNear,
  bladeShadowPose,
  bladeShadowRows,
  bladeShadowSlab,
  bladeShadowSpan,
  bladeShadowSpace,
  bladeShadowTexels,
  bladeShadowToLight,
  bladeShadowUv,
  type BladeShadowSpace,
} from './shadow.ts'
import {
  BLADE_SHADOW_MOVING,
  BLADE_SHADOW_NONE,
  BLADE_SHADOW_STILL,
  BLADE_SHADOW_CAPPED,
  BLADE_SHADOW_FULL,
  BLADE_SHADOW_LISTED,
  bladeShadowListWgsl,
  bladeShadowDrawnLayerWgsl,
  bladeShadowLevelsWgsl,
  bladeShadowCoverWgsl,
  bladeShadowDetWgsl,
  bladeShadowNearWgsl,
  bladeShadowPoseWgsl,
  bladeShadowRowsWgsl,
  bladeShadowSlabWgsl,
  bladeShadowSpanWgsl,
  bladeShadowSpaceWgsl,
  bladeShadowToLightWgsl,
} from './shadowWgsl.ts'

type V2 = [number, number]
type V3 = [number, number, number]

const run = shaderRun<{
  bladeShadowPose(
    slice: number,
    level: number,
    wind: number,
    last: number,
    uncached: boolean,
  ): number
  bladeShadowSpace(
    m: Mat,
    high: V3,
    low: V3,
    eyeHigh: V3,
    eyeLow: V3,
    ax: V3,
    ay: V3,
    az: V3,
  ): BladeShadowSpace
  bladeShadowDet(s: BladeShadowSpace): number
  bladeShadowSlab(
    s: BladeShadowSpace,
    det: number,
    lo: V2,
    hi: V2,
    y0: number,
    y1: number,
    eye: V3,
  ): number[]
  bladeShadowNear(s: BladeShadowSpace, c: V2, half: number, y: V2, eye: V3, lo: V2, hi: V2): boolean
  bladeShadowCover(a: V3, b: V3, c: V3, p: V2): number[]
  bladeShadowSpan(a: V3, b: V3, c: V3, y: number): number[]
  bladeShadowRows(tall: number): number
  bladeShadowToLight(d: V3): number[]
}>(
  wgslModule(
    bladeShadowPoseWgsl,
    bladeShadowSpaceWgsl,
    bladeShadowDetWgsl,
    bladeShadowSlabWgsl,
    bladeShadowNearWgsl,
    bladeShadowCoverWgsl,
    bladeShadowSpanWgsl,
    bladeShadowRowsWgsl,
    bladeShadowToLightWgsl,
  ),
  [
    'bladeShadowPose',
    'bladeShadowSpace',
    'bladeShadowDet',
    'bladeShadowSlab',
    'bladeShadowNear',
    'bladeShadowCover',
    'bladeShadowSpan',
    'bladeShadowRows',
    'bladeShadowToLight',
  ],
  {},
)

const close = (a: readonly number[], b: readonly number[], tolerance: number, what: string) => {
  assert.equal(a.length, b.length, what)
  for (let k = 0; k < a.length; k++)
    assert.ok(Math.abs(a[k]! - b[k]!) <= tolerance, `${what}: ${a} against ${b}`)
}

/** A sun's map: the world turned to the light's frame (`d` the way it travels), then scaled to UV
 *  over `across` metres about the shifted origin, its depth along the light over `depth` metres,
 *  column-major as the engine's (`shiftedToMapUv`). */
function sunMap(d: V3, across: number, depth = 200): number[] {
  const l = Math.hypot(...d),
    f = d.map((v) => v / l) as V3
  const up: V3 = Math.abs(f[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0]
  let r: V3 = [
    up[1] * f[2] - up[2] * f[1],
    up[2] * f[0] - up[0] * f[2],
    up[0] * f[1] - up[1] * f[0],
  ]
  const rl = Math.hypot(...r)
  r = r.map((v) => v / rl) as V3
  const u: V3 = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]]
  const m = new Array<number>(16).fill(0)
  for (let c = 0; c < 3; c++) {
    m[4 * c] = r[c]! / across
    m[4 * c + 1] = -u[c]! / across
    // The depth grows toward the light: the nearest caster holds the most.
    m[4 * c + 2] = -f[c]! / depth
  }
  m[12] = 0.5
  m[13] = 0.5
  m[14] = 0.5
  m[15] = 1
  return m
}

const SUNS: V3[] = [
  [0.3, -1, 0.2],
  [1, -0.12, 0.4],
  [-0.2, -0.05, -1],
  [0, -1, 0.0001],
]
const AXES: [V3, V3, V3][] = [
  [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  // A terrain turned a sixth of a turn and stretched along its x.
  [
    [1.2 * Math.cos(1), 0, -1.2 * Math.sin(1)],
    [0, 0.9, 0],
    [Math.sin(1), 0, Math.cos(1)],
  ],
]

/** A view of `sun`'s map about an eye at `eye` in the world, `shift` its own shift. */
function spaceOf(sun: V3, axes: [V3, V3, V3], eye: V3) {
  const m = sunMap(sun, 80)
  const shift: V3 = [-eye[0] + 0.25, -eye[1] - 0.5, -eye[2] + 0.125]
  const high = shift.map(Math.fround) as V3,
    low = shift.map((v, k) => v - high[k]!) as V3
  const eyeHigh = eye.map(Math.fround) as V3,
    eyeLow = eye.map((v, k) => v - eyeHigh[k]!) as V3
  return { m, args: [high, low, eyeHigh, eyeLow, ...axes] as const }
}

test('a page takes the blades in the layer its level asks, none past the last level', () => {
  for (const slice of [0, 1])
    for (let level = 2; level < 14; level++)
      for (const uncached of [false, true]) {
        const ours = bladeShadowPose(slice, level, 9, 11, uncached)
        assert.equal(run.bladeShadowPose(slice, level, 9, 11, uncached), ours)
        if (level > 11) assert.equal(ours, BLADE_SHADOW_NONE, 'past the last level')
        else if (level < 9)
          assert.equal(ours, slice === 0 ? BLADE_SHADOW_MOVING : BLADE_SHADOW_NONE, 'moving')
        else if (uncached)
          assert.equal(ours, slice === 0 ? BLADE_SHADOW_STILL : BLADE_SHADOW_NONE, 'uncached')
        else assert.equal(ours, slice === 1 ? BLADE_SHADOW_STILL : BLADE_SHADOW_NONE, 'still')
      }
  // A variety that casts no shadow (`lastLevel` -1) and still air (`windLevel` -1): nothing.
  for (let level = 0; level < 20; level++)
    for (const slice of [0, 1]) assert.equal(bladeShadowPose(slice, level, -1, -1, true), 0)
})

test('the shader and its twin find the same view, slab, nearness, cover, rows and way to the sun', () => {
  const eye: V3 = [1234.5678, 37.25, -987.125]
  for (const sun of SUNS)
    for (const axes of AXES) {
      const { m, args } = spaceOf(sun, axes, eye)
      const ours = bladeShadowSpace(m, ...args)
      const ran = run.bladeShadowSpace(new Mat(m), ...args)
      close(
        [...ran.base, ...ran.ex, ...ran.ey, ...ran.ez, ran.scale],
        [...ours.base, ...ours.ex, ...ours.ey, ...ours.ez, ours.scale],
        1e-5,
        'space',
      )
      const det = bladeShadowDet(ours)
      assert.ok(Math.abs(run.bladeShadowDet(ours) - det) <= 1e-9)
      const local: V3 = [40, 3, 52]
      for (let k = 0; k < 6; k++) {
        const lo: V2 = [0.3 + 0.03 * k, 0.4 - 0.02 * k],
          hi: V2 = [lo[0] + 0.01, lo[1] + 0.008]
        close(
          run.bladeShadowSlab(ours, det, lo, hi, -2 + k, 4 + k, local),
          bladeShadowSlab(ours, det, lo, hi, -2 + k, 4 + k, local),
          1e-3,
          'slab',
        )
        const c: V2 = [38 + k, 50 - k]
        assert.equal(
          run.bladeShadowNear(ours, c, 0.1, [0, 2], local, lo, hi),
          bladeShadowNear(ours, c, 0.1, [0, 2], local, lo, hi),
          'near',
        )
      }
      close(run.bladeShadowToLight(sun), bladeShadowToLight(sun), 1e-6, 'to the sun')
    }
  for (const tall of [0, 9.9, 10, 31.9, 32, 500])
    assert.equal(run.bladeShadowRows(tall), bladeShadowRows(tall))
  const tri: [V3, V3, V3] = [
    [10.2, 3.1, 0.25],
    [40.7, 90.3, 0.5],
    [2.5, 60, 0.75],
  ]
  for (let y = 0; y < 100; y += 7)
    for (let x = 0; x < 50; x += 3) {
      const p: V2 = [x + 0.5, y + 0.5]
      close(run.bladeShadowCover(...tri, p), bladeShadowCover(...tri, p), 1e-6, 'cover')
    }
  for (let y = 0; y < 100; y += 3) {
    const ours = bladeShadowSpan(...tri, y + 0.5)
    close(run.bladeShadowSpan(...tri, y + 0.5), ours, 1e-3, 'span')
  }
})

test("the slabs' boxes hold every root whose UV lies in the page at a height between theirs", () => {
  const eye: V3 = [300.5, 12, 410.25]
  let checked = 0
  for (const sun of SUNS)
    for (const axes of AXES) {
      const { m, args } = spaceOf(sun, axes, eye)
      const s = bladeShadowSpace(m, ...args)
      const det = bladeShadowDet(s)
      if (Math.abs(det) < 1e-12) continue
      const local: V3 = [20, 1.5, -14]
      const lo: V2 = [0.48, 0.47],
        hi: V2 = [0.5, 0.49]
      const y0 = -3,
        y1 = 7,
        slabs = 5
      for (let k = 0; k < slabs; k++) {
        const a = y0 + ((y1 - y0) * k) / slabs,
          b = y0 + ((y1 - y0) * (k + 1)) / slabs
        const box = bladeShadowSlab(s, det, lo, hi, a, b, local)
        // Points of the slab sampled: each one whose UV is in the page lies in the box.
        for (let n = 0; n < 400; n++) {
          const x = box[0]! - 3 + ((box[2]! - box[0]! + 6) * ((n * 37) % 101)) / 100,
            z = box[1]! - 3 + ((box[3]! - box[1]! + 6) * ((n * 53) % 97)) / 96,
            y = a + ((b - a) * ((n * 7) % 11)) / 10
          const uv = bladeShadowUv(s, [x, y, z], local)
          if (uv[0] < lo[0] || uv[0] > hi[0] || uv[1] < lo[1] || uv[1] > hi[1]) continue
          assert.ok(
            x >= box[0]! - 1e-6 &&
              x <= box[2]! + 1e-6 &&
              z >= box[1]! - 1e-6 &&
              z <= box[3]! + 1e-6,
            `${sun}: (${x}, ${y}, ${z}) out of ${box}`,
          )
          assert.ok(bladeShadowNear(s, [x, z], 1e-3, [a, b], local, lo, hi), 'its cell is near')
          checked++
        }
      }
    }
  assert.ok(checked > 100, `${checked} roots in the pages`)
})

test("a triangle covers the texels whose centres it holds, once each, its depth between its corners'", () => {
  const tri: [V3, V3, V3] = [
    [3.3, 1.2, 0.2],
    [120.5, 40.1, 0.6],
    [60.4, 127.9, 0.9],
  ]
  const texels = bladeShadowTexels(...tri, 128)
  // Its area, in texels, within the edge's share of its perimeter.
  const area = Math.abs(
    ((tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]) -
      (tri[1][1] - tri[0][1]) * (tri[2][0] - tri[0][0])) /
      2,
  )
  assert.ok(Math.abs(texels.length - area) < 300, `${texels.length} texels for ${area}`)
  assert.equal(new Set(texels.map(([x, y]) => `${x},${y}`)).size, texels.length)
  for (const [, , depth] of texels) assert.ok(depth >= 0.2 - 1e-9 && depth <= 0.9 + 1e-9)
  // Either winding, the same texels; off the page, none.
  assert.deepEqual(bladeShadowTexels(tri[0], tri[2], tri[1], 128).length, texels.length)
  assert.equal(bladeShadowTexels([200, 200, 0], [300, 210, 0], [250, 300, 0], 128).length, 0)
  assert.equal(bladeShadowTexels([-20, -20, 0], [-3, -2, 0], [-9, -30, 0], 128).length, 0)
  // A sliver thinner than a texel covers the centres it passes over, as a thin blade does.
  const thin = bladeShadowTexels([0, 64.4, 0.5], [128, 64.4, 0.5], [128, 64.7, 0.5], 128)
  assert.ok(thin.length > 0 && thin.length < 128 && thin.every(([, y]) => y === 64))
})

test("the rows' spans hold every centre the triangle covers, and a thin blade across a page tests its own", () => {
  // Every texel whose centre a triangle covers, found by testing the whole page.
  const brute = (a: V3, b: V3, c: V3) => {
    const out: string[] = []
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 128; x++)
        if (bladeShadowCover(a, b, c, [x + 0.5, y + 0.5])[0]) out.push(`${x},${y}`)
    return out.sort()
  }
  for (let n = 0; n < 60; n++) {
    const r = (k: number) => (((n * 7919 + k * 104729) % 2003) / 2003) * 180 - 26
    const tri: [V3, V3, V3] = [
      [r(1), r(2), 0.1],
      [r(3), r(4), 0.2],
      [r(5), r(6), 0.3],
    ]
    const ours = bladeShadowTexels(...tri, 128).map(([x, y]) => `${x},${y}`)
    assert.deepEqual(ours.sort(), brute(...tri), `triangle ${n}`)
  }
  // A blade 4 texels wide lying corner to corner: its own texels tested, not the page's square.
  const thin = bladeShadowTexels([0, 2, 0], [126, 128, 0], [128, 126, 0], 128)
  assert.ok(thin.length > 200)
  assert.ok(thin.tested! < 4 * thin.length, `${thin.tested} tested for ${thin.length}`)
  assert.equal(bladeShadowTexels([1, 1, 0], [50, 50, 0], [100, 100, 0], 128).tested, 0, 'no area')
})

/** `bladeShadowList` run over a scope of its own: the cells of a metre, the image's room and cells
 *  (`room`, `cells`), the counters and the items, the marks it stores, the phase. */
function listRun(phase: number, room: number, cells: number) {
  const scope = {
    uni: { cell: 1 },
    shade: { room, cells },
    counters: [0, 0, 0, 0, 0, 0, 0, 0],
    items: [] as unknown[],
    marks: [] as number[],
    pagedShadowRasterMarksStore: (at: number, value: number) => void scope.marks.push(at, value),
    atomicSub: (p: { get(): number; set(v: number): void }, value: number) => {
      const old = p.get()
      p.set(old - value)
      return old
    },
    BLADE_SHADOW_PHASE: phase,
  }
  const run = shaderRun<{
    bladeShadowList(
      page: number,
      map: number,
      address: number,
      mip: number,
      box: number[],
      y: V2,
      taken: V2,
      mark: number,
    ): number[]
  }>(wgslModule(bladeShadowListWgsl), ['bladeShadowList'], scope)
  return { run, scope }
}

test('a page listed marks its layer drawn, takes a share of the room at most, and the moving pages half of it', () => {
  // A box of 40 × 40 cells: four items, the page marked drawn at its layer's word for each.
  const { run, scope } = listRun(1, 2048, 1 << 18)
  const listed = run.bladeShadowList(7, 1, 0, 0, [0, 0, 39.5, 39.5], [0, 1], [0, 0], 512 + 7)
  assert.deepEqual(listed, [BLADE_SHADOW_LISTED, 1600, 4])
  assert.equal(scope.items.length, 4)
  assert.deepEqual(scope.marks, [519, 1, 519, 1, 519, 1, 519, 1])
  // A page whose band alone outgrows half the room: cut there, never listed as full.
  const big = listRun(1, 16, 1 << 18)
  const cut = big.run.bladeShadowList(7, 1, 0, 0, [0, 0, 400, 400], [0, 1], [0, 0], 7)
  assert.equal(cut[0], BLADE_SHADOW_CAPPED)
  assert.equal(cut[2], 8, 'half the room')
  assert.equal(big.scope.counters[0], 8)
  // The moving pages stop at half the image's room together; the still ones go on to the whole.
  const moving = listRun(0, 16, 1 << 18)
  moving.scope.counters[0] = 8
  assert.equal(
    moving.run.bladeShadowList(7, 1, 0, 0, [0, 0, 1, 1], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_FULL,
  )
  const still = listRun(1, 16, 1 << 18)
  still.scope.counters[0] = 8
  assert.equal(
    still.run.bladeShadowList(7, 1, 0, 0, [0, 0, 1, 1], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_LISTED,
  )
})

test("each map's levels are read on the device as the processor reads them, under the map's own bias", () => {
  const run = shaderRun<{
    bladeShadowLevels(distance: number, bias: number, wind: number, last: number): number[]
  }>(wgslModule(bladeShadowLevelsWgsl), ['bladeShadowLevels'], {})
  for (const distance of [0, 0.004, 3, 10, 30, 47, 120])
    for (const bias of [0, 0.7, 2.1, 4])
      for (const [wind, last] of [
        [-1, 20],
        [9, 20],
        [99, 11],
        [3, 2],
      ] as const)
        assert.deepEqual(
          run.bladeShadowLevels(distance, bias, wind, last),
          bladeShadowLevels(distance, bias, wind, last),
          `${distance} m, ${bias}, ${wind}, ${last}`,
        )
})

test('a page the room refuses leaves the counters as it found them: the next phase lists from the last written', () => {
  // The moving phase's half of the items taken: refused, the items' count unmoved, nor the cells'.
  const items = listRun(0, 16, 1 << 18)
  items.scope.counters[0] = 8
  items.scope.counters[4] = 100
  assert.equal(
    items.run.bladeShadowList(7, 1, 0, 0, [0, 0, 1, 1], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_FULL,
  )
  assert.deepEqual([items.scope.counters[0], items.scope.counters[4]], [8, 100])
  // The cells' half taken: refused, both unmoved.
  const cells = listRun(0, 16, 64)
  cells.scope.counters[4] = 32
  assert.equal(
    cells.run.bladeShadowList(7, 1, 0, 0, [0, 0, 1, 1], [0, 1], [0, 0], 7)[0],
    BLADE_SHADOW_FULL,
  )
  assert.deepEqual([cells.scope.counters[0], cells.scope.counters[4]], [0, 32])
  assert.equal(cells.scope.items.length, 0)
})

test('a page is marked drawn in the layer the maps read it from: the dynamic for every pose of a map drawn uncached', () => {
  const run = shaderRun<{ bladeShadowDrawnLayer(pose: number, uncached: boolean): number }>(
    wgslModule(bladeShadowDrawnLayerWgsl),
    ['bladeShadowDrawnLayer'],
    {},
  )
  for (const pose of [BLADE_SHADOW_STILL, BLADE_SHADOW_MOVING])
    for (const uncached of [false, true])
      assert.equal(run.bladeShadowDrawnLayer(pose, uncached), bladeShadowDrawnLayer(pose, uncached))
  assert.equal(bladeShadowDrawnLayer(BLADE_SHADOW_STILL, true), 0, 'uncached: the dynamic')
  assert.equal(bladeShadowDrawnLayer(BLADE_SHADOW_STILL, false), 1)
  assert.equal(bladeShadowDrawnLayer(BLADE_SHADOW_MOVING, false), 0)
})
