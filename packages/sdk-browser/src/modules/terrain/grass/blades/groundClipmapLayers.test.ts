// The ground clipmap of a view and a terrain (`groundClipmap.ts`): found again, one a layer, let go
// with the view, the device or the last variety asking it; the height layer's weight; a component
// held but not drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ensureGroundClipmap,
  followEye,
  followWrites,
  groundClipmapBytes,
  groundPrefixViews,
  releaseGroundClipmap,
  releaseGroundClipmapsUnasked,
  releaseGroundClipmapView,
} from './groundClipmap.ts'
import {
  GROUND_CLIPMAP_LEVELS as LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  groundAt,
} from './groundClipmapWgsl.ts'
import { clipmapDevice, hillsTerrain } from './groundClipmap.fixture.ts'
import { LAYER, assertWindows, clipmapAt } from './groundClipmapChecks.fixture.ts'

const CLIPMAP_BYTES = 5 * (SIDE * SIDE * 8 + 65 * 65 * 8) + 96

test("a clipmap is the view's, the terrain's and the layer's: found again, another layer its own, let go with the view", () => {
  const { clip, device, data, gpu, take, fake } = clipmapAt()
  assert.equal(ensureGroundClipmap(device, data, LAYER, gpu), clip)
  assert.equal(groundClipmapBytes(gpu), CLIPMAP_BYTES)
  const rock = ensureGroundClipmap(device, data, 0, gpu)
  assert.notEqual(rock, clip, 'another layer: its own clipmap')
  followEye(rock, 24, 24)
  assert.equal(take(rock).count, LEVELS * SIDE * SIDE, 'sent whole by its first eye')
  assert.equal(groundClipmapBytes(gpu), 2 * CLIPMAP_BYTES)
  const other = ensureGroundClipmap(device, hillsTerrain(), LAYER, gpu)
  assert.notEqual(other, clip)
  assert.equal(releaseGroundClipmap(data, gpu), true)
  assert.equal(releaseGroundClipmap(data, gpu), false)
  assert.equal(releaseGroundClipmapView(gpu), true)
  assert.equal(groundClipmapBytes(gpu), 0)
  assert.ok(fake.textures.every((t) => t.label?.startsWith('Trillion3D grass ground')))
})

// Two grasses of two layers on one terrain, one view: each reads its own layer's clipmap, so neither
// takes the other's — an image after the first sends nothing, and each holds its own layer's weights.
test('two grasses of two layers on one terrain keep a clipmap each, sent once', () => {
  const data = hillsTerrain()
  const kit = clipmapDevice(),
    gpu = {}
  const image = () => {
    const rock = ensureGroundClipmap(kit.device, data, 0, gpu)
    followEye(rock, 24, 24)
    let sent = kit.take(rock).count
    const grass = ensureGroundClipmap(kit.device, data, LAYER, gpu)
    followEye(grass, 24, 24)
    sent += kit.take(grass).count
    return { rock, grass, sent }
  }
  const first = image()
  assert.equal(first.sent, 2 * LEVELS * SIDE * SIDE, 'each sent whole once')
  const next = image()
  assert.equal(next.sent, 0, 'the next image sends nothing')
  assert.equal(next.rock, first.rock)
  assert.equal(next.grass, first.grass)
  assert.equal([next.rock.layer, next.grass.layer].join(), `0,${LAYER}`)
})

// A clipmap no variety of its terrain asks any more — its layer or its height layer left — goes,
// those still asked kept: an asker of none keeps the first of its layer.
test('a clipmap no variety asks any more is let go, those asked kept', () => {
  const data = hillsTerrain()
  const kit = clipmapDevice(),
    gpu = {}
  const plain = ensureGroundClipmap(kit.device, data, LAYER, gpu)
  const mown = ensureGroundClipmap(kit.device, data, LAYER, gpu, 0)
  const rock = ensureGroundClipmap(kit.device, data, 0, gpu)
  const asks = [
    { layer: LAYER, heightLayer: null },
    { layer: LAYER, heightLayer: 0 },
    { layer: 0, heightLayer: null },
  ]
  assert.equal(releaseGroundClipmapsUnasked(data, gpu, asks), false, 'each asked')
  assert.equal(releaseGroundClipmapsUnasked(data, gpu, asks.slice(1)), true)
  assert.equal(groundClipmapBytes(gpu), 2 * CLIPMAP_BYTES)
  assert.ok(kit.fake.destroyed.length === 0, 'retired with the image, not destroyed now')
  assert.equal(ensureGroundClipmap(kit.device, data, LAYER, gpu, 0), mown)
  assert.equal(ensureGroundClipmap(kit.device, data, 0, gpu), rock)
  // An asker of none of the layer reads the mown one: kept for it alone.
  assert.equal(releaseGroundClipmapsUnasked(data, gpu, [asks[0]!]), true)
  assert.equal(groundClipmapBytes(gpu), CLIPMAP_BYTES)
  assert.equal(ensureGroundClipmap(kit.device, data, LAYER, gpu), mown)
  assert.notEqual(mown, plain)
})

// The sends' views of their staging lists are kept by length rounded up to a whole step: a moving
// eye that sends rows and columns of every width keeps one a step at most, not one a width.
test("the sends' staging views are kept by lengths in whole steps, however the eye steps", () => {
  const { clip, take } = clipmapAt()
  let x = 24
  for (let step = 1; step <= 40; step++) {
    x += step * 0.5
    followEye(clip, x, 24 + step * 0.25)
    take(clip)
  }
  const { lengths, wholes } = groundPrefixViews()
  assert.ok(lengths.length > 0)
  for (const n of lengths) assert.ok(n % 1024 === 0 || wholes.includes(n), `a view of ${n}`)
})

test('a clipmap made on a replaced device is destroyed at once, the old device running nothing more', () => {
  const { clip, data, gpu, fake } = clipmapAt()
  const next = clipmapDevice()
  const made = ensureGroundClipmap(next.device, data, LAYER, gpu)
  assert.notEqual(made, clip)
  assert.equal(made.device, next.device)
  // The old textures and block destroyed now, not left on a retire list no submit will walk.
  for (const resource of [clip.heights, clip.words, clip.ranges, clip.block])
    assert.ok(fake.destroyed.includes(resource as never), resource.label)
  assert.equal(groundClipmapBytes(gpu), CLIPMAP_BYTES, 'one held')
})

test("the height layer's weight is the fourth channel, a clipmap a height layer, one asked for none shared", () => {
  const data = hillsTerrain()
  const kit = clipmapDevice(),
    gpu = {}
  const plain = ensureGroundClipmap(kit.device, data, LAYER, gpu)
  followEye(plain, 24, 24)
  kit.take(plain)
  assertWindows(plain, kit.texels, data)
  // A clipmap asked for none holds 1 there, every texel.
  assert.equal(groundAt(kit.texels, plain.origins, data.grid, 3.3, 7.9).heightWeight, 1)
  // Another variety of the layer, mown by layer 0: its own clipmap, the rock's weight in it.
  const mown = ensureGroundClipmap(kit.device, data, LAYER, gpu, 0)
  assert.notEqual(mown, plain)
  assert.equal(ensureGroundClipmap(kit.device, data, LAYER, gpu, 0), mown, 'found again')
  assert.equal(ensureGroundClipmap(kit.device, data, LAYER, gpu), plain, 'none: the first')
  assert.equal(groundClipmapBytes(gpu), 2 * CLIPMAP_BYTES)
  followEye(mown, 24, 24)
  kit.take(mown)
  assertWindows(mown, kit.texels, data)
  // Read as the layer's weight is, blended between the four texels about the point.
  const { samplesX } = data.grid,
    quad = data.grid.quad
  const rock = (i: number, j: number) => data.weights[2 * (j * samplesX + i)] / 255
  for (const [x, z] of [
    [3.3, 7.9],
    [20.05, 11.5],
    [40.2, 2.25],
  ]) {
    const g = groundAt(kit.texels, mown.origins, data.grid, x, z)
    assert.equal(g.level, 0)
    const i = Math.floor(x / quad),
      j = Math.floor(z / quad),
      fx = x / quad - i,
      fz = z / quad - j
    const low = rock(i, j) + (rock(i + 1, j) - rock(i, j)) * fx,
      high = rock(i, j + 1) + (rock(i + 1, j + 1) - rock(i, j + 1)) * fx
    assert.ok(Math.abs(g.heightWeight - (low + (high - low) * fz)) < 1e-9, `${x}, ${z}`)
  }
  // Only a clipmap asked for a height layer makes none share it: one asked for none is the first.
  const alone = {}
  const first = ensureGroundClipmap(kit.device, data, LAYER, alone, 0)
  assert.equal(ensureGroundClipmap(kit.device, data, LAYER, alone), first)
  assert.equal(releaseGroundClipmap(data, gpu), true)
  assert.equal(groundClipmapBytes(gpu), 0)
})

test('a component held but not drawn grows no blade: its quads holes at every level, sent again as it is drawn and left', () => {
  const { clip, texels, data, device, gpu, take } = clipmapAt(72, 72, hillsTerrain(1.5, 6))
  const { componentsX } = data.grid
  const held: ({ level: number } | undefined)[] = Array.from(
    { length: data.revisions.length },
    () => ({
      level: 0,
    }),
  )
  assert.equal(ensureGroundClipmap(device, data, LAYER, gpu, null, held), clip)
  assert.equal(followWrites(clip), false, 'every one drawn: nothing to send')
  const rank = 3 * componentsX + 2,
    quad = data.grid.quad
  const inside: [number, number][] = [
    [32.5 * quad, 51.25 * quad],
    [47.9 * quad, 48.1 * quad],
  ]
  const ground = (x: number, z: number) => groundAt(texels, clip.origins, data.grid, x, z)
  for (const [level, what] of [
    [-1, 'not drawn'],
    [1, 'drawn'],
  ] as const) {
    held[rank]!.level = level
    assert.equal(followWrites(clip), true, `${what}: sent again`)
    const { count } = take(clip)
    assert.ok(count > 0 && count < (LEVELS * SIDE * SIDE) / 4, `${what}: ${count} texels`)
    const drawn = (k: number) => held[k]!.level >= 0
    assertWindows(clip, texels, data, drawn)
    for (const [x, z] of inside) assert.equal(ground(x, z).hole, level < 0, `${what}: ${x}, ${z}`)
    assert.equal(followWrites(clip), false, `${what}: sent once`)
  }
  // A component no longer held is not drawn; one followed by none again is drawn.
  held[rank] = undefined
  assert.equal(followWrites(clip), true)
  take(clip)
  assert.equal(ground(...inside[0]).hole, true)
  ensureGroundClipmap(device, data, LAYER, gpu)
  assert.equal(followWrites(clip), true)
  take(clip)
  assert.equal(ground(...inside[0]).hole, false)
  assert.equal(followWrites(clip), false)
})

test('a held list of a revision is read again only once it moved, and sends then what a list read at each ask sends', () => {
  const data = hillsTerrain(1.5, 6),
    revised = clipmapAt(72, 72, data),
    plain = clipmapAt(72, 72, data)
  const levels = (): ({ level: number } | undefined)[] =>
    Array.from({ length: data.revisions.length }, () => ({ level: 0 }))
  const list: ({ level: number } | undefined)[] & { revision: number } = Object.assign(levels(), {
    revision: 0,
  })
  // Each component read of the revised list counted.
  let reads = 0
  const counted = new Proxy(list, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++
      return Reflect.get(target, key, receiver) as unknown
    },
  })
  const other = levels()
  ensureGroundClipmap(revised.device, data, LAYER, revised.gpu, null, counted)
  ensureGroundClipmap(plain.device, data, LAYER, plain.gpu, null, other)
  const sends = () => {
    const a = followWrites(revised.clip),
      b = followWrites(plain.clip)
    assert.equal(a, b)
    const x = revised.take(revised.clip),
      y = plain.take(plain.clip)
    assert.equal(x.count, y.count)
    assert.deepEqual([...x.written].sort(), [...y.written].sort())
    return a
  }
  assert.equal(sends(), false, 'every one drawn: nothing to send')
  reads = 0
  for (let k = 0; k < 3; k++) assert.equal(sends(), false)
  assert.equal(reads, 0, 'no revision moved: no component read')
  const rank = 3 * data.grid.componentsX + 2
  for (const [level, what] of [
    [-1, 'not drawn'],
    [1, 'drawn'],
  ] as const) {
    list[rank]!.level = other[rank]!.level = level
    list.revision++
    assert.equal(sends(), true, `${what}: sent again`)
    reads = 0
    assert.equal(sends(), false, `${what}: sent once`)
    assert.equal(reads, 0, `${what}: read once`)
  }
  // Let go: a held list's revision moves as one goes.
  list[rank] = other[rank] = undefined
  list.revision++
  assert.equal(sends(), true)
  // A write of the terrain alone reads the list with it, and sends the same texels.
  data.revisions[rank]++
  data.revision++
  sends()
})
