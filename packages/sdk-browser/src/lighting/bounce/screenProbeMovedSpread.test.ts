// The spread of the light that moved (#1598, `spMovedSpread`): what a mover gives a wall is one wide field, which each probe meets with
// one ray in 64 or none, as the image's jitter draws them. Each uniform probe takes the change of the probes of its window on its plane,
// by the tent of their tiles and by how far they stand against the nearest a mover was met there, and the pixel's share is read from
// that spread (`spMovedShare`): the field shown steps between neighbouring tiles as the real field does, never by one probe's draw. The
// change round a mover a wheel's width off keeps its place. A still world spreads none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { PROBE_MOVED_WORDS } from './screen/movedLightWgsl.ts'
import { temporalShader } from './screen/temporalWgsl.ts'

const filter = probeFilterShader(8, [4, 2])
const temporal = temporalShader(1, [4, 2], true, 1)
/** A float's 32 bits, and the float of 32 bits. */
const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
const float = (word: number) => new Float32Array(new Uint32Array([word]).buffer)[0]!
/** The flags of a record (a ray met what moves this image; its moved light is measured), and the nearest hit of a probe none of whose hits moves. */
const NOW = 1,
  GATED = 2,
  FAR = 0x7f7fffff
/** The wall: 16 × 16 uniform probes, a tile of 16 pixels each, 16 cm apart on the plane z = 0 facing +z, ten metres from the eye. */
const SIDE = 16,
  STEP = 0.16,
  LIGHT = 2000
const pointOf = (x: number, y: number) => [x * STEP, y * STEP, 0]

/** The records of the wall: the probe of tile (x, y) measured, its light `LIGHT`, the light come to it `came(x, y)` and, where some came,
 *  a ray of it on the mover `nearest` metres off. */
function wall(came: (x: number, y: number) => number, nearest = 6) {
  const words = new Array<number>(SIDE * SIDE * PROBE_MOVED_WORDS).fill(0)
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const at = (y * SIDE + x) * PROBE_MOVED_WORDS
      const come = came(x, y)
      words[at] = come > 0 ? GATED | NOW : GATED
      pointOf(x, y).forEach((value, k) => (words[at + 1 + k] = bits(value)))
      words[at + 4] = bits(10)
      for (let k = 0; k < 3; k++) [words[at + 5 + k], words[at + 8 + k]] = [LIGHT, come]
      words[at + 14] = come > 0 ? bits(nearest) : FAR
    }
  return words
}

const SP = {
  size: [SIDE * 16, SIDE * 16, 16, 0],
  grid: [SIDE, SIDE, SIDE, 0],
  mode: [0, 0, 0, 0],
  weights: [-10000, 0, 0, 0],
  foliage: [0, 0, 0, 0],
}

/** Every uniform probe of the records `probeMoved` spread (`spMovedSpread`, the kernel's one thread each), in place. */
function spread(probeMoved: number[]) {
  const run = shaderRun<{ spMovedSpread: (tile: number[]) => void }>(filter, ['spMovedSpread'], {
    sp: SP,
    probeMoved,
    spProbeOrDead: (tile: number[]) => ({
      P: pointOf(tile[0]!, tile[1]!),
      depth: 10,
      N: [0, 0, 1],
      speed: 0,
      foliage: false,
      hair: false,
    }),
  })
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) run.spMovedSpread([x, y])
  return probeMoved
}

/** The change the probe of tile (x, y) spread, its first channel. */
const changeAt = (probeMoved: number[], x: number, y: number) =>
  float(probeMoved[(y * SIDE + x) * PROBE_MOVED_WORDS + 16]!)

/** The share of its light that came the wall's pixel at the centre of the four probes from tile (x, y) reads (`spMovedShare`). */
function shownAt(probeMoved: number[]) {
  const { spMovedShare } = shaderRun<{ spMovedShare: (pixel: number[], s: object) => number[] }>(
    temporal,
    ['spMovedShare'],
    { sp: SP, probeMoved, spTileJitter: () => [0, 0], spDepthOf: () => 10 },
  )
  return (x: number, y: number) =>
    spMovedShare([x * 16 + 8, y * 16 + 8], {
      P: pointOf(x + 0.5, y + 0.5),
      N: [0, 0, 1],
      foliage: false,
    })[0]!
}

test('a wall a few probes of which meet a mover each image shows the field that came, stepping between tiles as the real field does', () => {
  // Each probe meets the mover with one ray or none, the more likely across the wall: a ray from a quarter of the probes at the left edge
  // to three quarters at the right. The real field is that likelihood times what one ray gives, over the light.
  let seed = 1598
  const next = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32
  const likely = (x: number) => 0.25 + (0.5 * x) / (SIDE - 1)
  const ray = 1000
  const probeMoved = spread(wall((x) => (next() < likely(x) ? ray : 0)))
  const shown = shownAt(probeMoved)
  const real = (x: number) => (likely(x + 0.5) * ray) / LIGHT
  // The pixels whose probes' windows, and their neighbours', lie whole on the wall.
  let worst = 0
  for (let y = 3; y < SIDE - 5; y++)
    for (let x = 3; x < SIDE - 5; x++) {
      const across = Math.abs(shown(x + 1, y) - shown(x, y)) - Math.abs(real(x + 1) - real(x))
      const down = Math.abs(shown(x, y + 1) - shown(x, y))
      worst = Math.max(worst, across, down)
    }
  // Measured by its own probe, a pixel's share stepped by a whole ray's over two probes: an eighth of the light and more.
  assert.ok(worst < 0.4 * real((SIDE - 1) / 2), `the steps past the real field's: ${worst}`)
})

test('round a mover met a wheel’s width off, the change keeps its place: the window weighs a probe by how far it stands against that distance', () => {
  const ray = 1000
  const probeMoved = spread(wall((x, y) => (x === 8 && y === 8 ? ray : 0), 0.1))
  assert.ok(changeAt(probeMoved, 8, 8) > 0.8 * ray, 'its own probe keeps most of it')
  assert.ok(changeAt(probeMoved, 10, 8) < 0.001 * ray, 'none two tiles off, 32 cm away')
})

test('a still world spreads none, and its pixels read no share', () => {
  const still = wall(() => 0)
  for (let at = 0; at < SIDE * SIDE; at++) still[at * PROBE_MOVED_WORDS] = 0
  const probeMoved = spread(still)
  for (let at = 0; at < SIDE * SIDE; at++)
    assert.deepEqual(
      probeMoved.slice(at * PROBE_MOVED_WORDS + 15, (at + 1) * PROBE_MOVED_WORDS),
      [0, 0, 0, 0, 0, 0, 0],
    )
  assert.equal(shownAt(probeMoved)(7, 7), 0)
})
