// The penumbra a sun's disk spreads its shadow by where it traces no ray (`penumbraWgsl.ts`), its shipped WGSL run in
// JavaScript (`shaderRun.fixture.ts`) over a 32 × 32 target of a flat wall facing a perspective camera of a quarter turn: a
// hard edge the filtered read drew becomes a penumbra centred on it, as wide across the light as the occluder's distance
// times the tangent of the sun's angular radius, hard at the contact, wider across an oblique light, and kept to the
// receiver's own surface; the occluder's distance is read past the suns' layers, each sun's own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { PN_REACH, vsmPenumbraWgsl } from './penumbraWgsl.ts'

const SIZE = 32
const NEAR = 0.1
/** The reverse-Z depth of a surface `distance` from the eye. */
const depthAt = (distance: number) => NEAR / distance
/** The column the shadow ends at: the pixels left of it are in umbra. A pixel of the wall 10 from the eye is 20 / 32 wide. */
const EDGE = 16

type Sun = [x: number, y: number, z: number, tangent: number]
interface World {
  /** A sun's share at a pixel, its layer `layer`. */
  share?: (x: number, y: number, layer: number) => number
  /** The occluder's distance at a pixel, the sun's of layer `layer` (−1 where none). */
  distance?: (x: number, y: number, layer: number) => number
  /** The wall's distance from the eye at a pixel. */
  wall?: (x: number, y: number) => number
  suns?: Sun[]
  copy?: boolean
  /** The program run, the shipped one unless given; and what each read of a normal is told. */
  program?: string
  normalRead?: () => void
}

/** The penumbra's program over `world`: the suns' shares in their layers, their occluders' distances past them. */
function penumbraOf({
  share = (x) => (x < EDGE ? 0 : 1),
  distance = (x) => (x < EDGE ? 25 : -1),
  wall = () => 10,
  suns = [[0, 0, 1, 0.1]],
  copy = false,
  program = vsmPenumbraWgsl(),
  normalRead = () => {},
}: World) {
  const layers = suns.length
  const dn = {
    rect: [0, 0, SIZE, SIZE],
    depthMap: [0, NEAR, -1, 0],
    scale: [1, 1, 2 / SIZE, 2 / SIZE],
    row0: [1, 0, 0, 0],
    row1: [0, 1, 0, 0],
    row2: [0, 0, 1, 0],
    phase: [copy ? 0 : PN_REACH, copy ? 1 : 0, 0, 1],
    extra: [layers, layers, 0, 0],
    suns: [...suns, [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]].slice(0, 4),
  }
  const run = shaderRun<{
    pnSoften: (p: number[], layer: number) => number[]
    pnFill: (tile: number[], index: number, layer: number) => void
  }>(program, ['pnSoften', 'pnFill'], {
    dn,
    dnDepth: { load: ([x, y]: number[]) => depthAt(wall(x!, y!)) },
    dnNormals: { load: () => (normalRead(), [0, 0, 1, 0]) },
    dnSrc: {
      load: ([x, y]: number[], layer: number) => [
        layer < layers ? share(x!, y!, layer) : distance(x!, y!, layer - layers),
        0,
        0,
        1,
      ],
    },
    // The group's memory: its tile's window (`pnFill`).
    pnShares: [],
    pnDistances: [],
    pnDepths: [],
  })
  let filled = ''
  /** The share of sun `layer` at pixel p as its group gives it: the window of its tile read by the group's 64 threads, then
   *  the pixel's own filter. */
  const soften = (p: number[], layer: number) => {
    const tile = p.map((v) => v - (v % 8))
    if (filled !== `${tile}/${layer}`)
      for (let index = 0; index < 64; index++) run.pnFill(tile, index, layer)
    filled = `${tile}/${layer}`
    return run.pnSoften(p, layer)[0]!
  }
  /** The shares of row 16 from column `from` to `to`, sun `layer`'s. */
  const row = (from: number, to: number, layer = 0) =>
    Array.from({ length: to - from + 1 }, (_, i) => soften([from + i, 16], layer))
  return { soften, row }
}

/** The pixels of `shares` strictly inside the penumbra. */
const softened = (shares: number[]) => shares.filter((v) => v > 0.02 && v < 0.98).length

test('a hard edge spreads into a penumbra centred on it, its half width the occluder’s distance times the sun’s tangent', () => {
  // 25 × 0.1 = 2.5 across the light, four pixels of the wall.
  const shares = penumbraOf({}).row(4, 28)
  for (let i = 1; i < shares.length; i++)
    assert.ok(shares[i]! >= shares[i - 1]! - 1e-12, `column ${4 + i}: ${shares}`)
  const at = (x: number) => shares[x - 4]!
  assert.ok(at(11) < 0.02 && at(4) === 0, `deep in umbra: ${shares}`)
  assert.equal(at(20), 1, 'past the penumbra, the light whole')
  assert.ok(at(EDGE - 1) < 0.5 && at(EDGE) > 0.5, `the half at the edge: ${shares}`)
  assert.ok(Math.abs(at(EDGE - 1) + at(EDGE) - 1) < 0.15, `centred: ${at(EDGE - 1)}, ${at(EDGE)}`)
  const width = softened(shares)
  assert.ok(width >= 5 && width <= 8, `about 2 × 4 pixels soft: ${width} (${shares})`)
})

test('at the contact the edge stays as the filtered read drew it: a penumbra under half a pixel is none', () => {
  const contact = penumbraOf({ distance: (x) => (x < EDGE ? 0.5 : -1) }).row(10, 22)
  assert.deepEqual(contact, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
})

test('a sun of no disk, and the copy pass, leave every share as it is', () => {
  const sharp = penumbraOf({ suns: [[0, 0, 1, 0]] }).row(10, 22)
  assert.deepEqual(sharp, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
  const copied = penumbraOf({ copy: true }).row(10, 22)
  assert.deepEqual(copied, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
})

test('the penumbra is the disk across the light: an oblique light stretches it over the wall', () => {
  // The light at 45° in the plane of the row: a step along the wall is 0.71 of one across the light.
  const square = softened(penumbraOf({}).row(4, 28))
  const oblique = softened(penumbraOf({ suns: [[Math.SQRT1_2, 0, Math.SQRT1_2, 0.1]] }).row(4, 28))
  // At 45°, 2.5 across the light spans 5.7 pixels of the wall: eight soft pixels or more, where the square light's
  // half width of four gives six, and a reach left unwidened by the cosine seven.
  assert.ok(oblique >= square + 2, `oblique ${oblique} against ${square}`)
})

test('the penumbra keeps to the receiver’s surface: a shadow on a farther wall does not spread onto the near one', () => {
  const walls = penumbraOf({ wall: (x) => (x < EDGE ? 20 : 10) })
  const [far, near] = walls.row(EDGE - 1, EDGE)
  assert.ok(near! > 0.999, `the near wall stays lit: ${near}`)
  assert.ok(far! < 0.001, `the far wall stays in umbra: ${far}`)
})

test('each sun reads its own occluder’s distance, past the suns’ layers', () => {
  // Sun 0 has no disk and an occluder at the contact; sun 1 a disk and an occluder 25 away.
  const two = penumbraOf({
    suns: [
      [0, 0, 1, 0],
      [0, 0, 1, 0.1],
    ],
    distance: (x, _y, sun) => (x < EDGE ? (sun ? 25 : 0.5) : -1),
  })
  const [shadow, lit] = two.row(EDGE - 1, EDGE, 1)
  assert.ok(shadow! > 0.02 && lit! < 0.98, `sun 1 spread: ${shadow}, ${lit}`)
  assert.deepEqual(two.row(EDGE - 1, EDGE, 0), [0, 1], 'sun 0 kept')
})

// Pixel 16 lit between a shadow 2 pixels left of it (occluder 10 away: a penumbra of 1, under the 1.25 to it) and one 6
// pixels right (occluder 30 away: 3, under the 3.75 to it): neither reaches it, and it keeps the light whole. Were their
// distances averaged regardless, their mean would spread a disk over the near shadow.
test('a shadowed pixel whose own penumbra cannot reach a pixel does not widen the pixel’s', () => {
  const both = penumbraOf({
    share: (x) => (x <= 14 || x >= 22 ? 0 : 1),
    distance: (x) => (x <= 14 ? 10 : x >= 22 ? 30 : -1),
  })
  assert.equal(both.row(16, 16)[0], 1)
})

test('a lit pixel near no shadowed one, and a share the projection never shadowed, are left as they are', () => {
  const lit = penumbraOf({ share: () => 1, distance: () => -1 }).row(10, 22)
  assert.ok(lit.every((v) => v === 1))
  // A shadow laid after the projection, with no occluder's distance: kept as it was laid.
  const laid = penumbraOf({ distance: () => -1 }).row(10, 22)
  assert.deepEqual(laid, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
})

/** Every share of sun 0 the program `program` gives over `world`, row by row, and the normals it read. */
const imageOf = (world: World, program: string) => {
  let normals = 0
  const { soften } = penumbraOf({ ...world, program, normalRead: () => normals++ })
  const shares: number[] = []
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) shares.push(soften([x, y], 0))
  return { shares, normals }
}

// An oblique light's disk: the taps a row above or below stand past it across the light (a step of the wall is a whole
// one across it there, 0.71 along the row). Such a tap's surface and share are not read, and every share is the one the
// filter that reads them gives (the shipped text with the skip taken out): its weight was 0.
test('a tap past the disk is not read, every share bit for bit the one of a filter that reads it', () => {
  const skip = 'if(rim<=0.0){continue;}'
  const shipped = vsmPenumbraWgsl()
  assert.ok(shipped.includes(skip))
  const world: World = { suns: [[Math.SQRT1_2, 0, Math.SQRT1_2, 0.1]] }
  const own = imageOf(world, shipped)
  const reading = imageOf(world, shipped.replace(skip, ''))
  assert.deepEqual(own.shares, reading.shares)
  assert.ok(
    own.normals < reading.normals,
    `${own.normals} normals read, ${reading.normals} reading all`,
  )
})

// The window a tile's taps read, once in the group's memory: every share the one of the filter that reads each tap's texel
// in the images (the shipped text, its window's six reads turned back into the images' own), on a square and an oblique
// light, two walls, a disk as wide as the reach (60 × 0.1 across the light: every tap out to the window's edge), and the
// tiles at the target's border, whose taps the rect clamps.
test('a tile’s window read once gives every share bit for bit the one of taps reading the images', () => {
  const shipped = vsmPenumbraWgsl()
  const reads = /pn(Share|Distance|Depth)\((\w+)\)/g
  assert.equal(shipped.match(reads)?.length, 6)
  const images = shipped.replace(reads, (_, read: string, q: string) =>
    read === 'Share'
      ? `dnLoad(${q},layer).r`
      : read === 'Distance'
        ? `dnLoad(${q},dn.extra.y+layer).r`
        : `textureLoad(dnDepth,${q},0)`,
  )
  const worlds: World[] = [
    {},
    { suns: [[Math.SQRT1_2, 0, Math.SQRT1_2, 0.1]] },
    { wall: (x) => (x < EDGE ? 20 : 10), share: (x, y) => (x + y < 30 ? 0 : 1) },
    { distance: (x) => (x < EDGE ? 60 : -1) },
  ]
  for (const world of worlds)
    assert.deepEqual(imageOf(world, shipped).shares, imageOf(world, images).shares)
})

// The pixel's own tap, which the search's first five taps and a narrow disk's first ones round to, weighed once: every
// share the one of the filter that weighs each of them (the shipped text, its two reuses never taken), fewer normals read.
test('the pixel’s own tap weighed once gives every share bit for bit the one of each tap weighed', () => {
  const shipped = vsmPenumbraWgsl()
  assert.equal(shipped.match(/all\(q==p\)/g)?.length, 2)
  const weighing = shipped.replace(/all\(q==p\)/g, 'false')
  // A disk of 5 × 0.1 across the light: 0.8 of a pixel of the wall, its first six taps on the pixel.
  const worlds: World[] = [{}, { distance: (x) => (x < EDGE ? 5 : -1) }]
  for (const world of worlds) {
    const own = imageOf(world, shipped)
    const each = imageOf(world, weighing)
    assert.deepEqual(own.shares, each.shares)
    assert.ok(own.normals < each.normals, `${own.normals} normals read, ${each.normals} weighing each`)
  }
})
