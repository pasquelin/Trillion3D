// The tiles the suns' penumbra lists by the words the projection writes of them (`penumbraWords.test.ts`): each with the bands gathered
// there, and those whose cells they read; the marks' shipped entry points run in JavaScript (`penumbraRun.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { PN_REACH } from './penumbraBandsWgsl.ts'
import { drawPenumbra, markPenumbra } from './penumbraRun.fixture.ts'
import { depthAt, wallParams } from './denoise.fixture.ts'
import { BANDS, SINE, projectedWords, wallPixel } from './penumbraTiles.fixture.ts'

/** The parameters the marks read of a view of `size` pixels, one sun's. */
const markParams = (size: number) => ({
  ...wallParams(size, [0, 0, 0, PN_REACH / DENOISE_GROUP]),
  extra: [1, 1, 1, 0],
})

// The suns' projection writes its tiles' words itself: a share above 0, and the reach of the penumbra of a pixel an occluder
// blocks. A shadow laid into the mask after it (a body's, a ray traced one) lowers shares the words do not tell of.
for (const radius of [4, 12, 20])
  test(`the penumbra of ${radius} pixels leaves every pixel of a tile the marks leave out as it is, a laid shadow’s too`, () => {
    const SIZE = 64
    const occluder = (radius * 20) / SIZE / 0.1
    const dn = {
      ...wallParams(SIZE, [0, 0, 0, PN_REACH / DENOISE_GROUP]),
      extra: [1, 1, 1, 0],
      suns: [[0, 0, 1, 0.1], ...Array.from({ length: 3 }, () => [0, 0, 0, 0])],
    }
    // The projection: a shadow over the first eight columns; a laid one over a block far from it, and across the shadow's edge.
    const projected = (x: number) => (x < 8 ? 0 : 1)
    const laid = (x: number, y: number) =>
      (x >= 40 && x < 60 && y >= 40 && y < 60) || (y < 4 && x < 12) ? 0.25 : 1
    const share = (x: number, y: number) => Math.min(projected(x), laid(x, y))
    const words = projectedWords(
      { width: SIZE, height: SIZE, suns: [{ direction: [0, 0, 1], sine: SINE }] },
      (x, y) => ({
        share: projected(x),
        distance: projected(x) < 1 ? occluder : -1,
        ...wallPixel(SIZE, x, y),
      }),
    )
    const { flags } = markPenumbra(words, dn)
    // Gathered as though every band reached every tile: what a tile left out would have lost.
    const { at } = drawPenumbra({
      dn,
      words: flags.map(() => [0xffff, 0]),
      dnDepth: { load: () => depthAt(10) },
      dnNormals: { load: () => [0, 0, 1, 0] },
      dnSrc: {
        load: ([x, y]: number[], layer: number) => [
          layer ? (projected(x!) < 1 ? occluder : -1) : share(x!, y!),
          0,
          0,
          1,
        ],
      },
    })
    let softened = 0
    // Rows across the laid shadows and clear of them.
    for (const y of [0, 3, 12, 41, 63])
      for (let x = 0; x < SIZE; x++) {
        const tile = Math.floor(y / DENOISE_GROUP) * 8 + Math.floor(x / DENOISE_GROUP)
        const changed = at(x, y) !== share(x, y)
        if (flags[tile]) softened += Number(changed)
        else assert.ok(!changed, `pixel ${x}, ${y} of a tile left out`)
      }
    assert.ok(softened > 0, 'the shadow’s own edge is softened')
    // The columns of tiles from the shadow's to the last a pixel of its penumbra lies in, and no farther.
    const columns = 1 + Math.ceil(radius / DENOISE_GROUP)
    assert.deepEqual(
      flags.map((flag) => flag > 0),
      flags.map((_, i) => i % 8 < columns),
    )
  })

test('a shadow hard at its contact lists no tile, however long its edge', () => {
  // The occluder stands so near that its penumbra is under half a pixel; one of twice the distance lists the tiles by the edge.
  const listed = (radius: number, edge = 20) =>
    markPenumbra(
      projectedWords(
        { width: 64, height: 64, suns: [{ direction: [0, 0, 1], sine: SINE }] },
        (x, y) => ({
          share: x < edge ? 0 : 1,
          distance: x < edge ? (radius * 20) / 64 / 0.1 : -1,
          ...wallPixel(64, x, y),
        }),
      ),
      markParams(64),
    ).listed.length
  assert.equal(listed(0.45), 0)
  assert.ok(listed(0.9) > 0)
  // Nor does a view wholly in the shadow, whose penumbras have no light to spread.
  assert.equal(listed(12, 64), 0)
})

// A penumbra hardly wider than a pixel reached every tile of the window that held a light, and four columns were gathered for one.
test('a tile in full shadow is listed where a penumbra brings it a light, not where one is in the window', () => {
  // The shadow ends inside the seventh column of tiles: its own tile alone holds both, and the next ones a pixel from it.
  const { flags, reduced } = markPenumbra(
    projectedWords(
      { width: 96, height: 96, suns: [{ direction: [0, 0, 1], sine: SINE }] },
      (x, y) => ({
        share: x < 52 ? 0 : 1,
        distance: x < 52 ? 20 / 96 / 0.1 : -1,
        ...wallPixel(96, x, y),
      }),
    ),
    markParams(96),
  )
  const listed = flags.slice(0, 12).flatMap((flag, i) => (flag ? [i] : []))
  assert.deepEqual(listed, [5, 6, 7])
  // Its quads are read no farther than the narrowest reach: a tile more on each side.
  assert.deepEqual([...new Set(reduced.map((tile) => tile % 12))].sort(), [4, 5, 6, 7, 8])
})

test('the tiles whose cells the penumbras read are listed once each, all those within the reach of one, and dispatched', () => {
  // A block of shadow in the view's midst, its penumbra of 14 pixels, and a pixel's far from it.
  const block = (x: number, y: number) => x >= 60 && x < 76 && y >= 64 && y < 72
  const speck = (x: number, y: number) => x === 100 && y === 20
  const size = 128
  const { flags, listed, reduced, args } = markPenumbra(
    projectedWords(
      { width: size, height: size, suns: [{ direction: [0, 0, 1], sine: SINE }] },
      (x, y) => ({
        share: block(x, y) || speck(x, y) ? 0 : 1,
        distance: block(x, y) ? (14 * 20) / size / 0.1 : speck(x, y) ? 20 / size / 0.1 : -1,
        ...wallPixel(size, x, y),
      }),
    ),
    markParams(size),
  )
  assert.equal(new Set(reduced).size, reduced.length)
  const gap = (a: number, b: number) =>
    Math.hypot(
      ...[a % 16, a >> 4].map((v, k) => Math.max(0, 8 * Math.abs(v - [b % 16, b >> 4][k]!) - 7)),
    )
  const within = flags.flatMap((_, tile) =>
    listed.some((from) => gap(from, tile) <= BANDS.pnFlagReach(flags[from]!, 0) + 0.5)
      ? [tile]
      : [],
  )
  assert.deepEqual(
    [...reduced].sort((a, b) => a - b),
    within,
  )
  assert.ok(listed.length > 20 && listed.length < within.length && within.length < 160)
  // The filter's dispatch, then the reduction's, in rows of 1024 groups.
  assert.deepEqual(args, [listed.length, 1, 1, 0, reduced.length, 1, 1, 0])
})

test('a list past a row of the dispatch goes on in the next', () => {
  const size = 320
  const words = Array.from({ length: 1600 }, () => [0xffff, 0])
  const { args, reduced } = markPenumbra(words, markParams(size))
  assert.equal(reduced.length, 1600)
  assert.deepEqual(args, [1024, 2, 1, 0, 1024, 2, 1, 0])
})
