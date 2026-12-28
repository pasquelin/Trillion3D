// The part of a sun's disk its map hides (`traceDiskWgsl.ts`), its shipped WGSL run in JavaScript over a sun's map of sheets held
// above a flat receiver, against the exact integral of the disk: an edge, a slit of light of 1 to 7 pixels between two occluders of
// different heights, the seam where two meet, thin posts, and an oblique receiver that never shadows itself. Pixels are two texels.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NOISES, above, exact, left, mapOf, type Sheet } from './traceDisk.fixture.ts'

/** The mean error, of 255, over the pixels of a row from `from` to `to`: of one image, of eight averaged, of the filtered read. */
const errors = (sheets: Sheet[], from: number, to: number) =>
  errorsOf(mapOf(sheets), sheets, from, to)
/** The same, of the reads `map` makes. */
function errorsOf(map: ReturnType<typeof mapOf>, sheets: Sheet[], from: number, to: number) {
  const sum = { one: 0, eight: 0, filtered: 0 }
  for (let i = from; i < to; i++) {
    const [x, y] = [i + 0.37, 128.2 + ((i * 7) % 5)]
    const truth = exact(sheets, x, y)
    const shares = NOISES.map((n) => map.disk(x, y, n).shadowFactor)
    const mean = shares.reduce((a, b) => a + b) / shares.length
    sum.one += shares.reduce((a, b) => a + Math.abs(b - truth), 0) / shares.length
    sum.eight += Math.abs(mean - truth)
    sum.filtered += Math.abs(map.filtered(x, y) - truth)
  }
  const level = (v: number) => (255 * v) / (to - from)
  return { one: level(sum.one), eight: level(sum.eight), filtered: level(sum.filtered) }
}
const between = (a: number, b: number) => (x: number) => x >= a && x < b
const within = (sheets: Sheet[], from: number, to: number, one: number, eight: number) => {
  const e = errors(sheets, from, to)
  const said = JSON.stringify(e)
  assert.ok(e.one < one, `one image: ${said}`)
  assert.ok(e.eight < eight, `eight averaged: ${said}`)
  assert.ok(e.one < e.filtered, `nearer than the filtered read: ${said}`)
}

test('an edge is as soft as its occluder is far, from one pixel to thirty', () => {
  for (const reach of [2, 6, 12, 30])
    within([{ reach, covers: left(128) }], 128 - reach, 128 + reach, 8, 3.5)
})

test('the light in a slit of 1 to 7 pixels between two occluders of different heights is the disk’s', () => {
  for (const [near, far] of [
    [2, 20],
    [8, 24],
  ])
    for (let gap = 1; gap <= 7; gap++)
      within(
        [
          { reach: near!, covers: left(128) },
          { reach: far!, covers: between(128 + gap, 400) },
        ],
        120,
        138 + gap,
        11,
        5,
      )
})

test('the seam where two occluders of different heights meet keeps both penumbras, on either side', () => {
  for (const [near, far] of [
    [3, 30],
    [30, 3],
  ])
    within(
      [
        { reach: near!, covers: left(128) },
        { reach: far!, covers: between(128, 144) },
      ],
      118,
      160,
      10,
      5,
    )
})

test('a thin post far over the ground leaves a faint wide shadow, not a line', () => {
  for (const width of [1, 2, 3])
    within([{ reach: 12, covers: between(128.3, 128.3 + width) }], 116, 142, 12, 4)
})

// Half lines laid on the map's axes meet a post along one of them by pairs, or miss it by pairs: the still ones lie between.
test('where nothing averages the images, a thin post leaves its faint shadow from the first one', () => {
  for (const reach of [4, 12]) {
    const sheets = [{ reach, covers: between(128.3, 129.3) }]
    const map = mapOf(sheets)
    let sum = 0
    const [count, step] = [4 * (reach + 2), 0.53]
    for (let i = 0; i < count; i++) {
      const [x, y] = [128.8 + (i - count / 2) * step, 128.2 + ((i * 7) % 5) * 0.37]
      sum += Math.abs(map.disk(x, y).shadowFactor - exact(sheets, x, y))
    }
    assert.ok((255 * sum) / count < 7, `${reach} pixels: ${(255 * sum) / count}`)
  }
})

test('a receiver wholly lit or wholly hidden is told by the first round of texels, one in the penumbra by them all', () => {
  const at = (x: number) => {
    const map = mapOf([{ reach: 12, covers: left(128) }])
    const { shadowFactor } = map.disk(x, 128)
    return [shadowFactor, map.texels()]
  }
  assert.deepEqual(at(145), [1, 32])
  assert.deepEqual(at(108), [0, 32])
  const [share, texels] = at(128)
  assert.ok(share! > 0.3 && share! < 0.7, `${share}`)
  assert.equal(texels, 56)
  // Every second texel hidden by chance is no wholly hidden receiver: light through a grid of holes is read to the end.
  const grid = mapOf([
    { reach: 12, covers: (x, y) => Math.floor(x) % 3 > 0 || Math.floor(y) % 3 > 0 },
  ])
  assert.ok(grid.disk(128, 128).shadowFactor > 0)
  assert.equal(grid.texels(), 56)
})

// The default reads 16 texels where the filter over the screen that drew the penumbra before read 17 and 16 pixels of the mask, their
// depths and normals. An edge's bound is under that filter's own mean error, its program run on the processor, image by image; a post's,
// 20.6 for that filter, once the images are averaged.
test('the default’s 16 texels draw an edge and a post nearer the exact disk than the screen’s filter did', () => {
  const ONE = { 12: 18.7, 24: 34.3 }
  for (const reach of [12, 24] as const) {
    const map = mapOf([{ reach, covers: left(128) }], [0, 0], undefined, 4)
    const e = errorsOf(map, [{ reach, covers: left(128) }], 128 - reach, 128 + reach)
    assert.ok(e.one < ONE[reach] - 3 && e.eight < 6, JSON.stringify(e))
  }
  const post = [{ reach: 12, covers: between(128.3, 133.3) }]
  const e = errorsOf(mapOf(post, [0, 0], undefined, 4), post, 116, 142)
  assert.ok(e.one < e.filtered / 2 && e.eight < 8, JSON.stringify(e))
})

test('the disk is read by the steps a sun’s trace is asked, four half lines at least and eight at most', () => {
  const texels = (asked: number) => {
    const map = mapOf([{ reach: 12, covers: left(128) }], [0, 0], undefined, asked)
    map.disk(128, 128)
    return map.texels()
  }
  assert.deepEqual([0, 2, 4, 5, 8, 64].map(texels), [16, 16, 16, 25, 56, 56])
})

test('an oblique receiver never shadows itself, whatever the half lines’ turn', () => {
  // The steepest plane a sun's read carries: 87° from facing it.
  for (const slope of [
    [0.2, 0],
    [-0.11, 0.17],
  ]) {
    const map = mapOf([], slope)
    const fewest = mapOf([], slope, undefined, 4)
    for (const noise of NOISES)
      for (let i = 0; i < 40; i++)
        for (const read of [map, fewest])
          assert.equal(read.disk(120 + i * 0.37, 131 + i * 0.21, noise).shadowFactor, 1)
  }
})

test('a receiver wholly under an occluder is dark, and told its distance', () => {
  const { shadowFactor, occluderDistance } = mapOf([{ reach: 6, covers: () => true }]).disk(
    128,
    128,
  )
  assert.equal(shadowFactor, 0)
  assert.ok(Math.abs(occluderDistance / above(6) - 1) < 1e-2, `${occluderDistance}`)
})

// The map keeps the higher occluder alone where the two overlap: the lower one seems to end at its edge.
test('no light passes between an occluder and the lower one that goes on under it', () => {
  for (const [low, high] of [
    [8, 12],
    [5, 10],
    [12, 28],
  ] as const)
    for (const asked of [4, 8]) {
      const over = { reach: high, covers: (x: number) => x >= 128 }
      const map = mapOf([{ reach: low, covers: () => true }, over], [0, 0], undefined, asked)
      let light = 0
      for (let x = 128 - high; x < 128 + high; x++)
        for (const n of NOISES) light = Math.max(light, map.disk(x + 0.37, 128, n).shadowFactor)
      assert.ok(light < 0.02, `${low} under ${high}, ${asked} half lines: ${light}`)
    }
})

// Slats of close heights, light between them: past the fewest half lines, the first round reads every other texel, and what it links
// over the ones it left would shut that light.
test('the light between the slats of a blind stays, at every count of half lines', () => {
  for (const [reach, climb] of [
    [12, 1.5],
    [20, 2],
  ] as const) {
    const slats = Array.from({ length: 9 }, (_, k) => ({
      reach: reach + climb * (k - 4),
      covers: between(88 + k * 10, 94 + k * 10),
    }))
    for (const asked of [5, 6, 8]) {
      const { eight } = errorsOf(mapOf(slats, [0, 0], undefined, asked), slats, 108, 148)
      assert.ok(eight < 9, `${reach} pixels, ${asked} half lines: ${eight}`)
    }
  }
})

test('the light under a higher occluder comes back by degrees as its height parts from the lower one’s', () => {
  for (const asked of [4, 8]) {
    const light = Array.from({ length: 28 }, (_, i) => {
      const reach = 20 + i * 0.5
      const over = { reach, covers: (x: number) => x >= 128 }
      const map = mapOf([{ reach: 10, covers: () => true }, over], [0, 0], undefined, asked)
      const shares = NOISES.map((n) => map.disk(128 + 0.4 * reach, 128, n).shadowFactor)
      return shares.reduce((a, b) => a + b) / shares.length
    })
    const jump = light.slice(1).reduce((most, v, i) => Math.max(most, Math.abs(v - light[i]!)), 0)
    assert.ok(jump < 0.06, `${asked} half lines: ${jump}`)
  }
})
