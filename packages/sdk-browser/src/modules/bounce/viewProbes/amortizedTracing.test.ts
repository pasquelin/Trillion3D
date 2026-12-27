// The view probes traced a share an image (`viewProbeAmortizedTracing`, `reuseWgsl.ts`, run in JavaScript by `shaderRun`): a tile takes
// its turn once in the period, the tiles of an image spread in an ordered dither; a probe whose turn it is not reads the last image's
// filtered probes round where its surface stood, unless one of its pixels holds a young history (uncovered, or cut where its light moved)
// or one of those probes stood on another plane — it is then traced at once. The screen stage neither marches nor lists a reused probe's
// rays: it writes the light they read.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { traceScreenShader } from './traceWgsl.ts'
import { YOUNG_PIXELS_BIT } from './reuseWgsl.ts'

const SCREEN = traceScreenShader(8, [4, 4], 'none', true, 'polyfill', true)

type Reuse = { reused: boolean; base: number[]; weights: number[] }
type Turn = { spTracedAt: (tile: number[], frame: number) => boolean }

/** The tiles of a 1920 × 1080 image at 32 pixels a tile traced at image `frame` of a period of `period` images. */
function tracedAt(period: number, frame: number) {
  const { spTracedAt } = shaderRun<Turn>(SCREEN, ['spTracedAt'], {
    sp: { lit: [0, 0, period, 0] },
  })
  const tiles: number[][] = []
  for (let y = 0; y < 34; y++)
    for (let x = 0; x < 60; x++) if (spTracedAt([x, y], frame)) tiles.push([x, y])
  return tiles
}

test('an image traces the period’s share of the probes, one tile of every two by two at a period of four, and each tile once a period', () => {
  const all = 60 * 34
  for (const period of [2, 3, 4, 8, 16]) {
    const count = new Map<string, number>()
    for (let frame = 100; frame < 100 + period; frame++) {
      const tiles = tracedAt(period, frame)
      // Each image its share: a whole share where the four by four block divides by the period, within a block's tiles else.
      assert.ok(Math.abs(tiles.length - all / period) <= 34 * 4, `${period}: ${tiles.length}`)
      for (const tile of tiles) count.set(tile.join(), (count.get(tile.join()) ?? 0) + 1)
    }
    assert.equal(count.size, all, `${period}: every tile traced within the period`)
    assert.ok(
      [...count.values()].every((n) => n === 1),
      `${period}: once each`,
    )
  }
  // A quarter: one tile of each 2 × 2 at every image, so no region waits for its light.
  for (let frame = 0; frame < 4; frame++) {
    const tiles = new Set(tracedAt(4, frame).map((t) => t.join()))
    assert.equal(tiles.size, all / 4)
    for (let y = 0; y < 34; y += 2)
      for (let x = 0; x < 60; x += 2) {
        const block = [0, 1, 2, 3].filter((k) => tiles.has([x + (k & 1), y + (k >> 1)].join()))
        assert.equal(block.length, 1, `frame ${frame}, block ${x},${y}`)
      }
  }
})

/** Whether the probe 3 (tile 5, 2) reuses at image `frame`: the setting `on`, its disocclusion word `word`, the probes round it holding
 *  it (`held`). */
function reuses(frame: number, word: number, held = true, on = true) {
  const { spReuseOf } = shaderRun<{
    spReuseOf: (index: number, probe: object, pixel: number[], tile: number[]) => Reuse
  }>(SCREEN, ['spReuseOf'], {
    sp: { lit: [0, 0, on ? 4 : 0, frame], size: [1920, 1080, 32, 0] },
    reuseFlags: [0, 0, 0, word],
    spReuseAround: () => ({ reused: held, base: [5, 2], weights: [1, 0, 0, 0] }),
  })
  return spReuseOf(3, { P: [0, 0, 5], depth: 5, N: [0, 0, -1] }, [170, 70], [5, 2]).reused
}

test('a probe reuses where its turn is not this image, and is traced at once where it is uncovered or its light moved', () => {
  // Tile (5, 2): its phase is that of (1, 0) in its 2 × 2, the second of the four.
  const turns = [0, 1, 2, 3].map((frame) => reuses(frame, 0))
  assert.equal(turns.filter((reused) => !reused).length, 1, `traced once in four: ${turns}`)
  const away = turns.indexOf(true)
  // A pixel of the probe holds a history younger than the period: traced, whatever its turn.
  assert.equal(reuses(away, YOUNG_PIXELS_BIT), false)
  // The spatial filter's own disocclusion bit alone does not force it.
  assert.equal(reuses(away, 1), true)
  // The last image's probes do not hold it (another plane, off the image): traced.
  assert.equal(reuses(away, 0, false), false)
  // The setting off (or no history): every probe traced at every image.
  assert.equal(reuses(away, 0, true, false), false)
})

/** The four probes the probe of point `P` (normal +z towards the eye, depth 5) reads, the last image drawing it at pixel `px` of a
 *  32-pixel tile at jitter 0, the probes' records `kept` (by corner, x then y). */
function around(px: number[], kept: (corner: number[]) => number[]) {
  const { spReuseAround } = shaderRun<{
    spReuseAround: (P: Vec3, N: Vec3, depth: number, pixel: number[]) => Reuse
  }>(SCREEN, ['spReuseAround'], {
    sp: { size: [1920, 1080, 32, 0], mode: [0, 0, 0, 0], grid: [60, 34, 40, 0] },
    reflectionView: {
      radianceViewProj: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
      radiance: [1920, 1080],
    },
    reuseInfo: {},
    spMotionOf: () => ({ ndc: [0, 0], speed: 0, before: [0, 0, 0] }),
    stillPast: () => [0, 0],
    ndcToPixel: () => px,
    spTileJitter: () => [0, 0],
    textureLoad: (_texture: unknown, at: number[]) => kept(at),
  })
  return spReuseAround([0, 0, 5], [0, 0, 1], 5, [0, 0])
}

test('a still probe reads its own last record; one beside it on another plane, worth reading, has it traced', () => {
  const plane = () => [0.3, 0.1, 5, 5]
  const still = around([5 * 32 + 0.5, 2 * 32 + 0.5], plane)
  assert.equal(still.reused, true)
  assert.deepEqual(still.base, [5, 2])
  assert.deepEqual(still.weights, [1, 0, 0, 0])
  // Moved half a tile: the four probes weigh a quarter each.
  const moved = around([5 * 32 + 16.5, 2 * 32 + 16.5], plane)
  assert.deepEqual(moved.weights, [0.25, 0.25, 0.25, 0.25])
  // The probe at the corner (6, 3) stood a metre behind: an edge uncovered, the probe traced.
  const edge = around([5 * 32 + 16.5, 2 * 32 + 16.5], (at) =>
    at[0] === 6 && at[1] === 3 ? [0, 0, 6, 6] : [0, 0, 5, 5],
  )
  assert.equal(edge.reused, false)
  // A probe that stood on no lit surface holds nothing.
  assert.equal(around([5 * 32 + 0.5, 2 * 32 + 0.5], () => [0, 0, 5, -1]).reused, false)
  // Off the last image: nothing to read.
  assert.equal(around([-3, 40], plane).reused, false)
})

/** The ray of lane `[2, 7]` of a probe that reuses with `weights` those from [5, 2] on, each texel `kept(at)`, the image's pre-exposure
 *  `exposed` times the last one's. */
function reusedRay(
  weights: number[],
  kept: (at: number[]) => number[],
  reuseMoving: object,
  exposed = 1,
) {
  const reads: number[][] = []
  const { spReusedRay } = shaderRun<{
    spReusedRay: (reuse: Reuse, t: number[]) => { light: number[]; hit: number }
  }>(SCREEN, ['spReusedRay'], {
    sp: { counts: [10, 0, 0, 8], grid: [60, 34, 40, 0], projection: [1, exposed, 0, 0] },
    reuseGather: { load: (at: number[]) => (reads.push([...at]), kept(at)) },
    reuseMoving,
  })
  const { light, hit } = spReusedRay({ reused: true, base: [5, 2], weights }, [2, 7])
  return { light, hit: hit >>> 0, reads }
}

test('a reused ray reads its lane’s own texel of the probes by their weights, the hit code of the heaviest as it stood, and their moving share', () => {
  const ray = reusedRay(
    [0.75, 0.25, 0, 0],
    (at) => (at[0]! < 48 ? [1, 2, 3, 128] : [3, 2, 1, 64]),
    { [2 * 60 + 5]: 1, [2 * 60 + 6]: 0 },
  )
  assert.deepEqual(ray.reads, [
    [5 * 8 + 2, 2 * 8 + 7],
    [6 * 8 + 2, 2 * 8 + 7],
  ])
  assert.deepEqual(ray.light, [1.5, 2, 2.5])
  assert.equal(ray.hit & 255, 128, 'the code, never decoded')
  assert.equal((ray.hit >>> 8) & 255, 191, 'three quarters of it moves')
})

// Mutant, red: `spHistoryExposure()` out of `spReusedRay` (`reuseWgsl.ts`): each turn of the probes would step the light at a change of exposure.
test('a reused ray gives the scene’s own light where the pre-exposure changed since the last image', () => {
  const last = 0.5,
    now = 2,
    light = [3, 2, 1]
  const kept = [...light.map((c) => c * last), 128]
  const ray = reusedRay([1, 0, 0, 0], () => kept, { [2 * 60 + 5]: 0 }, now / last)
  assert.deepEqual(
    ray.light.map((c) => c / now),
    light,
  )
})

test('a probe whose texel gathered no light lends none, and one with none of the four says so in its end word', () => {
  const lit = reusedRay([0.5, 0.5, 0, 0], (at) => (at[0]! < 48 ? [0, 0, 0, 0] : [4, 4, 4, 9]), {
    [2 * 60 + 5]: 0,
    [2 * 60 + 6]: 0,
  })
  assert.deepEqual(lit.light, [4, 4, 4])
  const none = reusedRay([1, 0, 0, 0], () => [0, 0, 0, 0], { [2 * 60 + 5]: 0 })
  assert.equal(none.hit & 255, 0, 'no code')
  assert.equal(none.hit >>> 16, 0x7fff, 'reused, and wholly open')
})

test('the screen stage marches and lists no ray of a reused probe, within the eight storage buffers every device binds', () => {
  assert.match(SCREEN, /let live=probe\.depth>0\.0&&!reuse\.reused&&/)
  assert.match(SCREEN, /let answer=spReusedOr\(reuse,t,preExposed\(seen\.radiance\),/)
  assert.ok([...SCREEN.matchAll(/var<storage/g)].length <= 8)
  const { spReusedOr } = shaderRun<{
    spReusedOr: (...args: [Reuse, number[], number[], number]) => object
  }>(SCREEN, ['spReusedOr'], { spReusedRay: () => ({ light: [9, 9, 9], hit: 0x80000004 }) })
  const traced = { reused: false, base: [0, 0], weights: [0, 0, 0, 0] }
  assert.deepEqual(spReusedOr(traced, [2, 3], [1, 2, 3], 7), { light: [1, 2, 3], hit: 7 })
  assert.deepEqual(spReusedOr({ ...traced, reused: true }, [2, 3], [1, 2, 3], 7), {
    light: [9, 9, 9],
    hit: 0x80000004,
  })
})
