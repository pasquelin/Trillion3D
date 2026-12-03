// The view probes round the van's face (#1598), their pure parts: the face pixel in the image drawn
// and the window of tiles about it, a probe's normal word, a probe's block — a uniform one's, an
// adaptive one's the tiles list — and the face pixel's texels decoded as the kernel writes them, and
// the lines they make.
import test from 'node:test'
import assert from 'node:assert/strict'
import { toHalf } from '../../../packages/math/src/float/half.ts'
import { probeLines } from './vanProbesLines.ts'
import {
  adaptiveBlocks,
  BEYOND,
  blockWords,
  faceTexels,
  imagePixel,
  PROBE_DIRECTIONS,
  probeBlocks,
  probeNormal,
  probeWindow,
  slotCount,
} from './vanProbesReport.ts'

const close = (actual: readonly number[], expected: readonly number[], within: number) =>
  expected.forEach((v, k) =>
    assert.ok(Math.abs(actual[k] - v) <= within, `${actual} and ${expected} at ${k}`),
  )
const bits = (value: number) => new Uint32Array(Float32Array.of(value).buffer)[0]
/** The 11-11-10 word of white, one in each channel (an exponent field of fifteen, no fraction). */
const WHITE = 960 | (960 << 11) | (480 << 22)
const NONE = 0xffffffff

/** A probe's word as the placement writes it (`spProbeWord`): the octahedral bytes of `n`, the
 *  speed's half float without its sign and last bit, the hair bit. */
function probeWord(n: readonly number[], speed: number, hair = false) {
  const sum = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2])
  const p = [n[0] / sum, n[1] / sum]
  const e = n[2] >= 0 ? p : [0, 1].map((k) => (1 - Math.abs(p[1 - k])) * (p[k] >= 0 ? 1 : -1))
  const q = e.map((v) => Math.floor(Math.min(Math.max(v * 0.5 + 0.5, 0), 1) * 255 + 0.5))
  return (q[0] | (q[1] << 8) | (((toHalf(speed) & 0x7ffe) | (hair ? 1 : 0)) << 16)) >>> 0
}

const GEOMETRY = {
  ...{ width: 1317, height: 886, tile: 16, tilesX: 83, tilesY: 56 },
  ...{ samplesX: 4, samplesY: 2 },
}
const SIDES = { tracing: 2, gather: 2 }

test('the face pixel in the image drawn, and five by three tiles about it held in the grid', () => {
  assert.deepEqual(imagePixel([1455, 930], [2634, 1772], [1317, 886]), [727, 465])
  assert.deepEqual(imagePixel([2633, 1771], [2634, 1772], [1317, 886]), [1316, 885])
  assert.deepEqual(probeWindow(GEOMETRY, SIDES, [727, 465], 1), {
    tiles: [43, 28, 5, 3],
    sizes: [2, 2, 8, PROBE_DIRECTIONS],
    pixel: [727, 465, 727, 465],
    bounds: [1317, 886, 1317, 886],
  })
  assert.deepEqual(probeWindow(GEOMETRY, SIDES, [0, 0], 1).tiles, [0, 0, 5, 3])
  assert.deepEqual(probeWindow(GEOMETRY, SIDES, [1316, 885], 1).tiles, [78, 53, 5, 3])
  const halved = probeWindow(GEOMETRY, SIDES, [727, 465], 2)
  assert.deepEqual(
    [halved.pixel, halved.bounds],
    [
      [727, 465, 363, 232],
      [1317, 886, 659, 443],
    ],
  )
})

test("a probe's normal word unfolds to its normal, on either half of the octahedron", () => {
  for (const n of [[0, 0, 1], [0.6, 0, 0.8], [0, -1, 0], [1, 2, -3].map((v) => v / Math.sqrt(14))])
    close(probeNormal(probeWord(n, 0)), n, 0.02)
})

/** The words of a window of two probes, two rays and two gather texels a side, a sample a tile: the
 *  second probe on the face, two of its rays white and two black, two marked moving, its first march
 *  meeting instance 2100 at 12.5 cm, the imprints' light there one, faded to nothing; the first tile's
 *  adaptive probe numbered past the atlas, the second's at index 9 on the face; then the face pixel's
 *  texels and the parameters. */
function windowWords() {
  const window = probeWindow(
    { ...GEOMETRY, tilesX: 2, tilesY: 1, samplesX: 1, samplesY: 1 },
    SIDES,
    [17, 3],
    1,
  )
  const size = blockWords(window)
  const words = new Uint32Array(slotCount(window) * size + 72 + 24)
  const floats = new Float32Array(words.buffer)
  words.set([BEYOND], 2 * size + 7)
  words.set([77], 2 * size + 5)
  floats.set([3.2, 0.9, -31.75, 43.7], 3 * size)
  words.set([probeWord([0, 0, 1], 0.5), 20 | (6 << 16), bits(0), 9], 3 * size + 4)
  const o = size
  floats.set([3.187, 0.86, -31.7, 43.7], o)
  words.set([probeWord([0, 0, 1], 0.5, true), 18 | (4 << 16), bits(0.25), 1], o + 4)
  words.set([WHITE, WHITE, 0, 0], o + 8)
  words.set([bits(2), bits(2) | 1, bits(2), bits(2) | 1], o + 12)
  for (let t = 0; t < 4; t++) floats.set([0.2, 0.4, 0.6, 10], o + 16 + 4 * t)
  const missed = [bits(-2), NONE, bits(-1), bits(-1)]
  for (let k = 0; k < PROBE_DIRECTIONS; k++)
    words.set(k ? missed : [bits(12.5), 2100, bits(1), 0], o + 32 + 4 * k)
  const tail = slotCount(window) * size
  for (let t = 0; t < 9; t++) {
    words.set([WHITE, toHalf(0.5) | (toHalf(-1) << 16), 0, 0], tail + 4 * t)
    words.set([WHITE, 0, 0, 0], tail + 36 + 4 * t)
  }
  words.set([1317, 886, 16, 3, 83, 56, 2, 0, 3, 0, 0, 0], tail + 72)
  floats.set([-100, -10, 0, 0, 0.05, 0, 0, 0, 0.005, 0, 0, 0.0001], tail + 84)
  return { window, words }
}

test("a probe's block reads back where the kernel writes it: record, rays, gather, marches", () => {
  const { window, words } = windowWords()
  assert.equal(blockWords(window), 8 + 8 + 16 + 4 * PROBE_DIRECTIONS)
  const [, probe] = probeBlocks(words, window)
  assert.deepEqual(probe.tile, [1, 0])
  assert.equal(probe.index, 1)
  close(probe.P, [3.187, 0.86, -31.7], 1e-5)
  close([probe.depth, probe.speed, probe.moving], [43.7, 0.5, 0.25], 1e-5)
  close(probe.N, [0, 0, 1], 0.01)
  assert.deepEqual(probe.pixel, [18, 4])
  assert.deepEqual(probe.rays, { light: [0.5, 0.5, 0.5], black: 0.5, moving: 0.5, end: 2 })
  close([...probe.gather.light, probe.gather.code], [0.2, 0.4, 0.6, 10], 1e-6)
  assert.deepEqual(probe.marches[0], { hit: 12.5, instance: 2100, light: 1, fade: 0 })
  assert.deepEqual(probe.marches[1], { hit: -2, instance: NONE, light: -1, fade: -1 })
})

test('the adaptive probes the tiles list: one numbered past the atlas, one read where its number puts it', () => {
  const { window, words } = windowWords()
  assert.equal(slotCount(window), 4, 'two uniform probes, then a rank of each tile')
  const [beyond, adaptive, ...rest] = adaptiveBlocks(words, window)
  assert.deepEqual([beyond, rest], [{ tile: [0, 0], rank: 0, beyond: 77 }, []])
  assert.ok('P' in adaptive, 'a probe the second tile lists')
  assert.deepEqual(
    [adaptive.tile, adaptive.rank, adaptive.index, adaptive.pixel],
    [[1, 0], 0, 9, [20, 6]],
  )
  close([...adaptive.P, adaptive.depth, adaptive.speed], [3.2, 0.9, -31.75, 43.7, 0.5], 1e-5)
})

test("the face pixel's texels: an estimate of the integration, the history, the parameters", () => {
  const { window, words } = windowWords()
  const texels = faceTexels(words, window, 24)
  assert.deepEqual(texels.integrated[4], {
    light: [1, 1, 1],
    moving: 0.5,
    noise: -1,
    read: true,
    rough: [0, 0, 0],
    back: [0, 0, 0],
  })
  assert.deepEqual(texels.history[8].irradiance, [1, 1, 1])
  assert.deepEqual([...texels.params.subarray(0, 4)], [1317, 886, 16, 3])
})

test('the lines: the parameters, a row a probe off the face, its marches, the face pixel', () => {
  const { window, words } = windowWords()
  const face = { point: [3.187, 0.86, -31.75], normal: [0, 0, 1], depth: 43.7, canvas: [1455, 930] }
  const at = { size: 0, grid: 4, mode: 8, weights: 12, scene: 16, motion: 20 }
  const blocks = probeBlocks(words, window)
  const lines = probeLines(face, window, blocks, faceTexels(words, window, 24), at, {
    side: 1,
    final: 0,
  })
  assert.match(lines[0], /records 1, gather 0\): image 1317×886, tile 16, grid 83×56, jitter 3;/)
  assert.match(lines[0], /bias 0\.050 m, marches from 0\.0001 m, speed threshold 0\.005,/)
  assert.match(lines[0], /plane weights -100 \/ -10;/)
  assert.match(lines[0], /face pixel \(17, 3\) under canvas \(1455, 930\), depth 43\.70 m$/)
  // The probe 5 cm off the face toward the eye, its normal the face's, its plane's weight whole; half
  // its rays black, half moving; its gather's luminance; its one march meeting the van, faded.
  const probe = lines.find((l) => l.includes('*(1,0)'))!
  assert.match(probe, / \(18,4\) +5\.0 +1\.00 +43\.70 +0\.500 +0\.25 /)
  assert.match(probe, / 0\.500 +0\.50 +0\.50 +2\.0 +0\.372 +1\.000 /)
  assert.match(probe, /1\/1\/1 \[2100\]$/)
  const marches = lines.find((l) => l.includes('marches of'))!
  assert.match(marches, /\(1,0\) at \(-?0\.0, -?0\.0, 5\.0\) cm off the face,/)
  assert.match(marches, /unfaded\/fade: N 12\.5\/2100\/1\.000\/0\.00; 30°0 -;/)
  const [integrated, history] = lines.slice(-2)
  assert.match(
    integrated,
    /integrated: light \(1\.000, 1\.000, 1\.000\), moving 0\.50, noise -1\.00 \(estimated\)/,
  )
  assert.match(history, /history: irradiance \(1\.000, 1\.000, 1\.000\)/)
})
