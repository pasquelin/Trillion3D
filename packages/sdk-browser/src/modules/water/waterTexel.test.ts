// The one texel of the bed a temporal pass takes where the water shows it (`waterTexelWgsl.ts`, #1774), at the near edge of a stone two
// centimetres over the bed. The water lays the stone's image up to a texel over that of the bed beside it, which the scene's copy still
// shows: read as the ray ends, one place showed the stone or the bed as the image's jitter fell, in dots all along the edge.
// Mutants, each red here: the stone before the texel not asked, the place not told, a texel left out read all the same, the mask's
// share left out, the sign of the place, a place over a texel off told.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { seen } from './waterRefraction.fixture.ts'
import { WATER_TEXEL_WGSL } from './waterTexelWgsl.ts'

const [WIDE, HIGH] = [320, 240]
const COLUMN = 160
/** How near the stone's true edge a sample may show either, texels: half the copy's own step, and what a place is told in. */
const EDGE = 0.55
const shot = (row: number, z: number) => ({
  depth: 0.5,
  pitch: 42,
  ior: 1.33,
  display: [2 * WIDE, 2 * HIGH] as const,
  scale: 0.5,
  eye: 0.75,
  at: [(COLUMN + 0.5) / WIDE, (row + 0.5) / HIGH] as const,
  pole: { x: 0, z, lean: 0, half: 0.5, top: -0.48, foot: -0.4802, deep: 0.05 },
})

/** Every sample of the rows about the stone, as it slides by a tenth of a texel: what it shows, and whether it is what the water shows
 *  where the sample is told, `EDGE` nearer and farther alike. */
const samples = Array.from({ length: 12 }, (_, n) => -1.245 + n * 0.0014).flatMap((z) =>
  Array.from({ length: 24 }, (_, i) => 98 + i).map((row) => {
    const { pole, place } = seen({ ...shot(row, z), nearest: 0 })
    const there = [-EDGE, 0, EDGE].map((off) => seen(shot(row + place[1]! + off, z)).meets)
    return { stone: pole > 0.5, place, there }
  }),
)

test('a sample at the edge of a stone over the bed shows what the water shows where it is told', () => {
  const stones = samples.filter(({ stone }) => stone).length
  assert.ok(stones > 60 && samples.length - stones > 60, `${stones} of ${samples.length} show it`)
  const wrong = samples.filter(({ stone, there }) => there.every((met) => met !== stone))
  assert.equal(wrong.length, 0, JSON.stringify(wrong.slice(0, 4)))
  assert.ok(
    samples.some(({ place }) => Math.abs(place[1]!) > 0.5),
    'the stone is told past its texel where it hides the bed',
  )
})

const SIZE = [64, 48] as const
type Texel = { uv: number[]; place: number[]; share: number }
type Behind = { depth: number; weights: number[]; mask: number[] }
/** The shipped reads over a copy whose texel (x, y) shows the light (x, y, 0). */
const { waterTexelAt, waterBedColor } = shaderRun<{
  waterTexelAt: (eye: { uv: number[] }, uv: number[], at: number[], behind: Behind) => Texel
  waterBedColor: (uv: number[], behind: Behind, texel: Texel, sole: number) => { color: number[] }
}>(wgslProgram('', [WATER_TEXEL_WGSL(false)]), ['waterTexelAt', 'waterBedColor'], {
  water: { scene: [...SIZE, 1 / SIZE[0], 1 / SIZE[1]] },
  waterColor: 'colour',
  waterPoint: null,
  textureLoad: (_: unknown, [x, y]: number[]) => [x, y, 0, 1],
  textureGather: () => [7, 7, 7, 7],
})
const inView = (texels: number[]) => texels.map((v, axis) => v / SIZE[axis]!)
/** The texel (10, 20), shown `off` texels from the pixel, `kept` of its weight and `mask` of its light seen. */
const texelOff = (off: readonly number[], kept = 1, mask = 1) => {
  const behind = { depth: 1, weights: [1 - kept, 0, 0, kept], mask: [1, 1, 1, mask] }
  const [centre, bent] = [
    [10.5, 20.5],
    [3, 9],
  ]
  const eye = { uv: inView(centre!.map((v, axis) => v - bent![axis]! - off[axis]!)) }
  const texel = waterTexelAt(eye, inView(centre!), inView(bent!), behind)
  return { texel, color: waterBedColor(inView(centre!), behind, texel, 1).color }
}

test('one texel is read alone, tells how far off it lies, and the mask takes its share', () => {
  for (const off of [
    [0, 0],
    [0.2, 0.4],
    [-0.3, 0.9],
    [0.7, -0.6],
  ]) {
    const { texel, color } = texelOff(off)
    texel.place.forEach((v, axis) => assert.ok(Math.abs(v - off[axis]!) < 1e-4, `${off}: ${v}`))
    assert.deepEqual(color, [10, 20, 0])
  }
  assert.deepEqual(texelOff([0, 0], 1, 0.5).color, [5, 10, 0])
})

test('the four texels are read where the one is left out, or lies over a texel off', () => {
  for (const { texel, color } of [texelOff([0, 0], 0), texelOff([1.1, 0]), texelOff([0, -1.1])]) {
    assert.ok(texel.share < 0)
    assert.deepEqual(color, [7, 7, 7])
  }
})
