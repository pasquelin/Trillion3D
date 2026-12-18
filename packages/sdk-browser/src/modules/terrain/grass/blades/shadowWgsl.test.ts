// The blades' shadows' maths (`shadowWgsl.ts`, its twin `shadow.ts`): the shipped text run on the
// processor (`shaderRun`) answers as the twin; a page takes the blades in the layer its level asks,
// none past the last level; the box a slab of a page's strip lists holds every root whose blade may
// reach the page; a triangle covers the texels whose centres it holds, its depth between its
// corners'.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  bladeShadowBent,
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
} from './shadow.ts'
import {
  BLADE_SHADOW_MOVING,
  BLADE_SHADOW_NONE,
  BLADE_SHADOW_STILL,
  bladeShadowLevelsWgsl,
  bladeShadowPagesGroupsWgsl,
} from './shadowWgsl.ts'
import { bladeShadowNoneMoves } from './shadowPass.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { type V2, type V3, run, close, SUNS, AXES, spaceOf } from './shadowWgsl.fixture.ts'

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

test('a push moves the pages its bent blades cast into alone: the shader as its twin', () => {
  const eye: V3 = [1234.5678, 37.25, -987.125]
  const y: V2 = [-1.5, 0.5]
  for (const sun of SUNS) {
    const { m, args } = spaceOf(sun, AXES[0]!, eye)
    const base = bladeShadowSpace(m, ...args).base.slice(0, 2) as V2
    // A box of four metres a side, two to its east and north of the eye.
    const bent = [2, 2, 6, 6]
    let under = 0
    for (let i = -8; i <= 8; i++)
      for (let j = -8; j <= 8; j++) {
        // Pages of a twentieth of the map's UV about the eye's.
        const lo: V2 = [base[0] + 0.01 * i, base[1] + 0.01 * j],
          hi: V2 = [lo[0] + 0.01, lo[1] + 0.01]
        const ours = bladeShadowBent(m, base, lo, hi, bent, y)
        assert.equal(run.bladeShadowBent(new Mat(m), base, lo, hi, bent, y), ours)
        if (ours) under++
      }
    // The box casts into a few pages of the window, never all of them.
    assert.ok(under > 0 && under < (17 * 17) / 4, `${under} pages moved under ${sun}`)
    // A box that holds nothing moves none.
    const page: V2 = [base[0], base[1]]
    assert.equal(bladeShadowBent(m, base, page, [1, 1], [1, 1, -1, -1], y), false)
    assert.equal(run.bladeShadowBent(new Mat(m), base, page, [1, 1], [1, 1, -1, -1], y), false)
  }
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

test("the pages' phases run a thread a page the image clears, none where it clears none: every rank a dispatch over the whole list would run below the count", () => {
  const groups = shaderRun<{ bladeShadowPagesGroups(listed: number, pool: number): number[] }>(
    wgslModule(bladeShadowPagesGroupsWgsl),
    ['bladeShadowPagesGroups'],
    {},
  )
  for (const pool of [1, 7, 512, 4096, 1 << 16])
    for (const listed of [0, 1, 63, 64, 65, pool, 2 * pool - 1, 2 * pool, 2 * pool + 9]) {
      const [x, y] = groups.bladeShadowPagesGroups(listed, pool) as [number, number]
      // The ranks the phases ran over the whole list and kept (`i < listed`, `2 * pool` threads).
      const kept = Math.min(listed, 2 * pool)
      const threads = x * y * 64
      assert.ok(threads >= kept, `${listed} of ${pool}: ${threads} threads`)
      assert.ok(threads < kept + 64 * x || kept === 0, `${listed} of ${pool}: no row too many`)
      assert.ok(x <= 65535, 'a row holds in a dimension')
      if (kept === 0) assert.equal(x, 0, 'none dispatched at an image that clears none')
    }
})

test('a wind and a push that move no level leave every map without a moving level: no static layer asks to move', () => {
  const levels = shaderRun<{
    bladeShadowLevels(distance: number, bias: number, wind: number, last: number): number[]
  }>(wgslModule(bladeShadowLevelsWgsl), ['bladeShadowLevels'], {})
  let moved = 0
  for (const wind of [-1, 0, 1, 9])
    for (let last = -1; last <= 22; last += 1)
      for (const distance of [0, 0.004, 0.5, 3, 30, 400, 1e5])
        for (const bias of [-3.5, -1, 0, 0.25, 2, 5]) {
          const [, moving] = levels.bladeShadowLevels(distance, bias, wind, last) as [
            number,
            number,
          ]
          const none = bladeShadowNoneMoves({ windLevel: wind, pushLevel: wind } as never)
          // No moving level (-1): a clipmap's level, 0 at least, is never below it.
          if (none)
            assert.equal(moving, -1, `wind ${wind}, last ${last}, ${distance} m, bias ${bias}`)
          else if (moving > 0) moved++
        }
  assert.ok(moved > 0, 'a wind that moves a level is seen')
  assert.equal(bladeShadowNoneMoves({ windLevel: -1 } as never), true, 'no push: none')
  assert.equal(bladeShadowNoneMoves({ windLevel: -1, pushLevel: 3 } as never), false)
  assert.equal(bladeShadowNoneMoves({ windLevel: 4, pushLevel: -1 } as never), false)
})
