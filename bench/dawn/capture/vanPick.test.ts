// The face pixel's pick as the integration makes it (#1598), its pure part: the entry `vanPick`
// assembling on the integration's own program (every name it calls the engine's at hand), the words
// it writes decoded, and the lines — the probes the pixel reads, uniform or adaptive, and the
// indexing checked end to end: a listed probe's pixel against its sample's, its record against the
// surface at that pixel, the readback's block against the integration's record. Mutant, red here:
// the entry calling a function the engine no longer holds (`spJitterOffset`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { assertProgramAssembles } from '../../../packages/sdk-browser/src/gpu/core/wgslNames.fixture.ts'
import { integrateShader } from '../../../packages/sdk-browser/src/lighting/bounce/screen/integratePassWgsl.ts'
import { PICK_WGSL } from './vanPick.ts'
import { PICK_HEAD, PICK_SLOT, pickLines, pickOf, pickWords } from './vanPickReport.ts'
import { probeWindow, type AdaptiveBlock } from './vanProbesReport.ts'

test('the entry assembles on the integration’s own program, classified or not, reduced or not', () => {
  for (const [integrate, classified] of [
    [1, true],
    [2, true],
    [1, false],
  ] as const) {
    const code = integrateShader(1, integrate, 0, [4, 2], false, false, 1, classified)
    assertProgramAssembles(`${code}\n${PICK_WGSL}`, 'vanPick', `integrate ${integrate}`)
  }
})

const GEOMETRY = { width: 1497, height: 1007, tile: 32, tilesX: 47, tilesY: 32 }
const SAMPLES = { samplesX: 2, samplesY: 1 }
/** Two tiles, (10, 5) and (11, 5), two samples each. */
const WINDOW = {
  ...probeWindow({ ...GEOMETRY, ...SAMPLES }, { tracing: 2, gather: 2 }, [352, 170], 1),
  tiles: [10, 5, 2, 1] as [number, number, number, number],
}
const FACE = { point: [0, 0, -47], normal: [0, 0, 1], depth: 47, canvas: [1451, 929] }
const pack = (x: number, y: number) => (x | (y << 16)) >>> 0

/** The words of a pick: the face pixel (352, 170) on the face, reading the adaptive probe #3 at (3, 32) — the first tile's first
 *  rank, its record the surface at its pixel — at 0.8 and the wheel's uniform probe (26, 16) at 0.2; the second tile's first rank
 *  at a pixel not its sample's, its record half a metre from the surface there, its second rank numbered past the atlas. */
function pickWordsOf() {
  const words = new Uint32Array(pickWords(WINDOW))
  const floats = new Float32Array(words.buffer)
  words.set([pack(352, 170), 1], 0)
  floats.set([0, 0, -47, 0, 0, 1, 0.0213, 47], 2)
  words[10] = 120
  floats.set([0, 0.18, 0, 0, 0.1, 0.3, 0, 0, 0.25, 0.25, 0.25, 0.25], 12)
  words[24] = pack(25, 16)
  words.set([pack(3, 32)], 25)
  floats.set([0.9, 0.95], 26)
  words[28] = 1
  words.set([pack(3, 32), pack(26, 16), pack(25, 17), pack(26, 17)], 41)
  floats.set([0.8, 0.2, 0, 0], 45)
  words[49] = 1
  floats.set([0.04, 0.008, -1, -1, 0.4, 0.3, 0.2, 0.1], 50)
  words.set([1504, 451, 47, 2], 58)
  floats.set([0.5, 0.11], 62)
  const slot = (q: number, at: number[], record: number[], now: number[]) => {
    const o = PICK_HEAD + q * PICK_SLOT
    words.set([2, 3 + q, 1504 + 3 + q, pack(3 + q, 32), pack(at[0], at[1]), pack(at[2], at[3])], o)
    floats.set([...record, 47, 0, 0, 1, 0.5, ...now], o + 6)
    words[o + 17] = 1
    floats.set([0.9, 0.95, 0.04, 0, 0, 1], o + 18)
  }
  slot(0, [330, 170, 330, 170], [0.1, 0, -47], [0.1, 0, -47])
  slot(2, [360, 170, 361, 170], [0.5, 0, -47.5], [0.5, 0, -47])
  words.set([1, 999], PICK_HEAD + 3 * PICK_SLOT)
  return words
}

/** The readback's block of an adaptive probe at index `index` and point `P` (`adaptiveBlocks`). */
const block = (tile: number[], rank: number, index: number, P: number[]): AdaptiveBlock => ({
  tile,
  rank,
  index,
  P,
  depth: 47,
  N: [0, 0, 1],
  speed: 0.5,
  pixel: [330, 170],
  moving: 0.1,
  rays: { light: [0.04, 0.04, 0.04], black: 0.5, moving: 0.2, end: 3 },
  gather: { light: [0.03, 0.03, 0.03], code: 10 },
  marches: Array.from({ length: 13 }, () => ({ hit: 12, instance: 2100, light: 0.01, fade: 0 })),
})

test('the pick decodes where the entry writes it: the pixel, its corners, what it reads, the ranks listed', () => {
  const pick = pickOf(pickWordsOf(), WINDOW)
  assert.deepEqual(
    [pick.pixel, pick.tile, pick.valid, pick.estimated],
    [[352, 170], [25, 16], true, false],
  )
  assert.deepEqual(pick.picked[0].place, [3, 32])
  assert.ok(
    Math.abs(pick.picked[1].weight - 0.2) < 1e-6 && pick.best[0].found && !pick.best[1].found,
  )
  assert.deepEqual([pick.placed, pick.uniform, pick.most, pick.gridX], [120, 1504, 451, 47])
  assert.ok(
    pick.weights.blend.every((v, k) => Math.abs(v - [0.4, 0.3, 0.2, 0.1][k]!) < 1e-6),
    `the place whatever the probe: ${pick.weights.blend}`,
  )
  assert.deepEqual(
    pick.slots.map((s) => [s.tile, s.rank, s.beyond, s.number]),
    [
      [[10, 5], 0, false, 3],
      [[11, 5], 0, false, 5],
      [[11, 5], 1, true, 999],
    ],
  )
})

test('the lines name what the pixel reads, uniform or adaptive, and the indexing end to end', () => {
  const blocks = [block([10, 5], 0, 1507, [0.1, 0, -47]), block([11, 5], 0, 1510, [0.5, 0, -47.5])]
  const lines = pickLines(FACE, pickOf(pickWordsOf(), WINDOW), blocks, -10000)
  const read = lines.find((l) => l.includes('pick: reads'))!
  assert.match(
    read,
    /reads a measure: 0 adaptive #3 at \(3,32\) ×0\.800, light 0\.040; 1 uniform \(26,16\) ×0\.200,/,
  )
  assert.match(read, /2 -; 3 -; Σ 0\.034; their irradiance/)
  assert.match(
    read,
    /irradiance along it 0\.110, extra occlusion 0\.50; adaptive probes placed 120 of 451$/,
  )
  const indexing = lines.find((l) => l.includes('indexing:'))!
  assert.match(indexing, /2 adaptive probes listed in the window's tiles, 1 past the atlas;/)
  // The second tile's probe: its pixel not its sample's, its record not the surface there, its block read at another index.
  assert.match(indexing, /a pixel not its sample's: \(11,5\)#0;/)
  assert.match(indexing, /a record not the surface at its pixel \(> 1 cm\): \(11,5\)#0;/)
  assert.match(indexing, /a block read elsewhere than the integration's record: \(11,5\)#0$/)
  const first = lines.find((l) => l.includes('adaptive (10,5)#0:'))!
  assert.match(
    first,
    /number 3, index 1507 at \(3,32\); pixel \(330,170\); record 0\.0 cm along n,/,
  )
  assert.match(
    first,
    /now 0\.0 cm from it, N·n 1\.00; weight by the plane for the face pixel 0\.900\/0\.950;/,
  )
  const second = lines.find((l) => l.includes('adaptive (11,5)#0:'))!
  assert.match(second, /pixel \(360,170\) \(its sample \(361,170\)\); record -50\.0 cm along n,/)
  assert.match(second, /the surface at its pixel now 50\.0 cm from it/)
  // The rows of the readback's blocks, and the marches of the one the pixel reads.
  assert.ok(lines.some((l) => / \(10,5\)#0 +\(330,170\) +0\.0 +1\.00 +47\.00 +0\.500 /.test(l)))
  const marches = lines.filter((l) => l.includes('marches of'))
  assert.equal(marches.length, 1)
  assert.match(marches[0], /marches of \(10,5\)#0 at \(10\.0, 0\.0, 0\.0\) cm off the face,/)
})

test('a pick whose probes are listed where they stand flags nothing', () => {
  const words = pickWordsOf()
  const floats = new Float32Array(words.buffer)
  const o = PICK_HEAD + 2 * PICK_SLOT
  words[o + 5] = pack(360, 170)
  floats.set([0.5, 0, -47.5], o + 14)
  const blocks = [block([10, 5], 0, 1507, [0.1, 0, -47]), block([11, 5], 0, 1509, [0.5, 0, -47.5])]
  const indexing = pickLines(FACE, pickOf(words, WINDOW), blocks, -10000).find((l) =>
    l.includes('indexing:'),
  )!
  assert.match(indexing, /its sample's: none; .*\(> 1 cm\): none; .*integration's record: none$/)
})
