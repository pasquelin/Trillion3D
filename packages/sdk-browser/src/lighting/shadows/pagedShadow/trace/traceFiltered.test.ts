// The filtered read of a light with no ray (`traceFilteredWgsl.ts`), run from the shipped WGSL: a flat
// receiver never shadows itself however steep its plane, an occluder's edge gives a share that moves
// smoothly and evenly with the receiver (no texel step), and a texel no page maps lets the light through.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  pagedShadowLocalsProjectionWgsl,
  pagedShadowSunsProjectionWgsl,
} from '../../../../modules/shadows/kit.fixture.ts'
import { pagedShadowLayout } from '../layout.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'

const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
const SUNS = pagedShadowSunsProjectionWgsl(LAYOUT)
const K = wgslConstants(SUNS)
const TEXELS = K.PAGED_SHADOW_LEVEL0_TEXELS
/** A mapped, drawable entry at the pool's first page: the word the table reads give. */
const MAPPED = (K.PAGED_SHADOW_ENTRY_MAPPED_BIT | K.PAGED_SHADOW_ENTRY_DRAWABLE_BIT) >>> 0
/** World = map UV and depth; a depth unit is a hundredth of a unit of the light view's distance. */
const IDENTITY = Array.from(IDENTITY_MATRIX4)
const record = {
  shiftedToMapUv: new Mat(IDENTITY),
  planesToMapUv: new Mat(IDENTITY),
  lightViewToClip: new Mat(IDENTITY.map((v, i) => (i === 10 ? -0.01 : v))),
  finestMip: 0,
}
const bits = new Float32Array(1)
const asWord = (depth: number) => {
  bits[0] = depth
  return new Uint32Array(bits.buffer)[0]!
}
type Result = { shadowFactor: number; rayCount: number; occluderDistance: number }
/** The receiver plane's slope the reads take (\`pagedShadowDepthGradientUv\`), set before each read. */
let plane = [0, 0]
/** The reads over a pool whose texel (x, y) of the first page stores `depth(x, y)`, every table word `word`. */
const over = (code: string, name: string, depth: (x: number, y: number) => number, word = MAPPED) =>
  shaderRun<Record<string, (...args: unknown[]) => Result>>(code, [name], {
    ...K,
    pagedShadow: { poolRowShift: LAYOUT.poolRowShift },
    // No edge bounds built: every window is the taps' (`edgeTest.test.ts` proves the bounds' answers).
    pagedShadowEdgeBoundsLoad: () => 0,
    pagedShadowProjectionData: [record],
    pagedShadowTableEntryOf: () => 0,
    pagedShadowTableWord: () => word,
    pagedShadowPoolLoad: (t: number[]) => asWord(depth(t[0]!, t[1]!)),
    pagedShadowDepthGradientUv: () => plane,
  })
const sun = (depth: (x: number, y: number) => number, word = MAPPED) => {
  const run = over(SUNS, 'pagedShadowSunFiltered', depth, word)
  return (u: number, v: number, z: number, slope: number[]) => {
    plane = slope
    // Its level asked is another than the one that maps it: the window reads its own pages.
    const m = { handle: { id: 0 }, level: { id: 1 }, pInMap: [0, 0, 0] }
    return run.pagedShadowSunFiltered!(m, [u / TEXELS, v / TEXELS, z], [0, 0, 1], true)
  }
}
const Y = 20.5
/** An occluder at depth 0.9 over the texels left of `edge`, the receiver's flat plane at 0.5 elsewhere. */
const wall = (edge: number) => (x: number) => (x < edge ? 0.9 : 0.5)

/** The steepest plane a sun's read carries, in this map's depth per UV: tan 87° (20) times the depth a unit
 *  of distance takes (0.01) over the UV a unit across takes (1). */
const STEEPEST = 0.2

test('a flat receiver never shadows itself up to the steepest plane, at 87° from facing the sun', () => {
  for (const slope of [
    [0, 0],
    [0.15, -0.1],
    [-STEEPEST, STEEPEST],
    [STEEPEST, 0],
  ]) {
    // The plane's own depth at each texel's centre, as the map stores it.
    const plane = (x: number, y: number) =>
      0.5 + (slope[0]! * (x + 0.5 - 10.3) + slope[1]! * (y + 0.5 - Y)) / TEXELS
    const share = sun(plane)(10.3, Y, 0.5, slope).shadowFactor
    assert.equal(share, 1, `slope ${slope}`)
  }
  // Steeper, the plane carried is held there: the texels it climbs to shadow it, as a plane so near
  // the light's direction is all but unlit.
  const steep = (x: number) => 0.5 + (300 * (x + 0.5 - 10.3)) / TEXELS
  assert.ok(sun(steep)(10.3, Y, 0.5, [300, 0]).shadowFactor < 1)
})

test('an edge gives a share that moves evenly with the receiver, half at the edge itself', () => {
  const read = sun(wall(10))
  assert.equal(read(6, Y, 0.5, [0, 0]).shadowFactor, 0, 'deep in the shadow')
  assert.equal(read(14, Y, 0.5, [0, 0]).shadowFactor, 1, 'far in the light')
  assert.ok(Math.abs(read(10, Y, 0.5, [0, 0]).shadowFactor - 0.5) < 1e-6, 'half at the edge')
  // A tenth of a texel moves the share by a thirtieth at most: no step, three texels of ramp.
  let last = 0
  for (let u = 7.5; u <= 12.5; u += 0.1) {
    const share = read(u, Y, 0.5, [0, 0]).shadowFactor
    assert.ok(share >= last - 1e-6, `never darker further out: ${u}`)
    assert.ok(share - last <= 1 / 30 + 1e-6, `no step at ${u}: ${last} to ${share}`)
    last = share
  }
})

test('the occluder distance is the blocked texels’, a texel no page maps lets the light through', () => {
  const blocked = sun(wall(10))(6, Y, 0.5, [0, 0])
  // (0.5 − 0.9) / −0.01: the occluder 40 units nearer the light than the receiver.
  assert.ok(Math.abs(blocked.occluderDistance - 40) < 1e-4, `${blocked.occluderDistance}`)
  assert.equal(blocked.rayCount, 1)
  assert.equal(sun(wall(10), 0)(6, Y, 0.5, [0, 0]).shadowFactor, 1, 'unmapped')
})

test('a local light’s read is the same filter on its map, none where no page maps the window', () => {
  const LOCALS = pagedShadowLocalsProjectionWgsl(LAYOUT, 'rg32uint')
  const local = (word: number) => {
    const run = over(LOCALS, 'pagedShadowLocalFiltered', wall(10), word)
    return (u: number) => {
      plane = [0, 0]
      return run.pagedShadowLocalFiltered!(
        {
          handle: { id: 0 },
          pInMap: [u / TEXELS, Y / TEXELS, 0.5],
          mapPoint: [u / TEXELS, Y / TEXELS, 0.5, 1],
        },
        0,
        [0, 0, 1],
        -1,
        true,
      )
    }
  }
  const read = local(MAPPED)
  assert.equal(read(6).shadowFactor, 0)
  assert.equal(read(14).shadowFactor, 1)
  assert.ok(Math.abs(read(10).shadowFactor - 0.5) < 1e-6)
  assert.equal(local(0)(10).rayCount, 0, 'no page: the empty trace')
})

test('a texel past a local map’s edge reads the edge’s: a cube face’s seam leaks no light', () => {
  const LOCALS = pagedShadowLocalsProjectionWgsl(LAYOUT, 'rg32uint')
  const run = over(LOCALS, 'pagedShadowLocalFiltered', () => 0.9)
  plane = [0, 0]
  // 0.6 of a texel inside the right edge: the window's last column lies past it, and reads the edge's
  // occluder, the whole window shadowed.
  const u = (TEXELS - 0.6) / TEXELS
  const m = { handle: { id: 0 }, pInMap: [u, Y / TEXELS, 0.5], mapPoint: [u, Y / TEXELS, 0.5, 1] }
  assert.equal(run.pagedShadowLocalFiltered!(m, 0, [0, 0, 1], -1, true).shadowFactor, 0)
})
