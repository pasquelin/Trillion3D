// Which texel of the last image a screen hit takes its light from (`reflectionPastShown`, `past.ts`), run in JavaScript by `shaderRun`:
// the texel its place lies in where the depth the last image kept there is the hit's; else the nearest of its eight neighbours that
// keeps it; none where none of the nine does. Under the antialiasing's own jitter, a bulb two pixels wide covers other columns from one
// image to the next: every hit the march finds on it in this image is shown by the last, a pixel off where its edge moved, where the
// texel the hit was found in alone showed it in about half of them (`reflection-under-jitter.gpu.ts`, the floor's bulbs).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { reflectionPastWgsl } from './past.ts'
import { TAA_SAMPLES, taaJitter } from '../../post/taa/jitter.ts'

type Vec2 = [number, number]
type Past = { pixel: Vec2; z: number; valid: boolean }
type Shown = { texel: Vec2; shown: boolean }

/** The proof page's canvas. */
const SIZE: Vec2 = [96, 64]
/** The depths the last image kept: the bulb's, the wall's behind it (device depths, reverse-Z); the history's thickness. */
const BULB = 0.5,
  WALL = 0.1,
  THICKNESS = 0.01

/** A level surface: the depth a place expects is its own under every texel's centre. */
const LEVEL: Vec2 = [0, 0]

/** The shipped functions over the depths the last image kept, `kept(x, y)` a texel's (the depth it held is the last image's), under a
 *  perspective whose linear depth is the inverse of the device depth, the hit's surface level. */
function shipped(kept: (x: number, y: number) => number) {
  const history = {}
  const run = shaderRun<{
    reflectionPastShown: (past: Past, noise: number, thickness: number, slope: Vec2) => Shown
    reflectionPastAgrees: (past: Past, noise: number, thickness: number, slope: Vec2) => boolean
  }>(wgslModule(reflectionPastWgsl(1)), ['reflectionPastShown', 'reflectionPastAgrees'], {
    reflectionView: {
      radianceViewProj: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0]),
      radiance: [SIZE[0], SIZE[1], 0, 1],
      jitter: [0, 0, 0, 0],
      traced: [1, 1, 0, 0],
      slab: [0, 0, 1, 1],
    },
    view: { viewport: [SIZE[0], SIZE[1], 0, 0] },
    temporalVectors: {},
    reflectionDepthHistory: history,
    hizDepth: {},
    hizPyramid: {},
    hizLevels: { level: [[0, SIZE[0], SIZE[1], 0]], count: [1, 0, 0, 0] },
    textureDimensions: () => SIZE,
    textureLoad: (t: object, at: number[]) =>
      t === history ? [kept(at[0]!, at[1]!), 0, 0, 0] : [0, 0, 0, 0],
  })
  return {
    reflectionPastShown: (past: Past, noise: number, thickness: number) =>
      run.reflectionPastShown(past, noise, thickness, LEVEL),
    reflectionPastAgrees: (past: Past, noise: number, thickness: number) =>
      run.reflectionPastAgrees(past, noise, thickness, LEVEL),
  }
}

/** The texels holding the bulb, by their columns and rows. */
const bulbAt = (columns: number[], rows: number[]) => (x: number, y: number) =>
  columns.includes(x) && rows.includes(y) ? BULB : WALL
const at = (pixel: Vec2, z = BULB): Past => ({ pixel, z, valid: true })

test('a hit whose texel the last image showed it in takes that texel, the nearest of the others that showed it where it did not, none where none of the nine did', () => {
  const run = shipped(bulbAt([10], [22, 23]))
  // Its own texel holds it: that one, though a neighbour holds it too — a still view reads the texel it read before.
  assert.deepEqual(run.reflectionPastShown(at([10.9, 22.95]), 0.5, THICKNESS), {
    texel: [10, 22],
    shown: true,
  })
  // Its own texel (11, 23) held the wall: the depth test refuses it there, and the nearest neighbour that held the bulb stands.
  const edge = at([11.2, 23.1])
  assert.equal(run.reflectionPastAgrees(edge, 0.5, THICKNESS), false)
  assert.deepEqual(run.reflectionPastShown(edge, 0.5, THICKNESS), { texel: [10, 23], shown: true })
  assert.deepEqual(run.reflectionPastShown(at([11.2, 22.4]), 0.5, THICKNESS), {
    texel: [10, 22],
    shown: true,
  })
  // Two pixels off, or the place's surface nowhere in the nine: hidden, or moved.
  assert.equal(run.reflectionPastShown(at([12.5, 22.5]), 0.5, THICKNESS).shown, false)
  assert.equal(run.reflectionPastShown(at([11.2, 23.1], 0.3), 1, THICKNESS).shown, false)
  assert.equal(
    run.reflectionPastShown({ pixel: [10.5, 22.5], z: BULB, valid: false }, 0.5, THICKNESS).shown,
    false,
    'a place the last image did not hold',
  )
  // Held within the image: a place on its edge looks at no texel past it.
  const corner = shipped(bulbAt([0], [1]))
  assert.deepEqual(corner.reflectionPastShown(at([0.2, 0.3]), 0.5, THICKNESS), {
    texel: [0, 1],
    shown: true,
  })
})

test('under the antialiasing’s own jitter every hit the march finds on a bulb two pixels wide is shown by the last image', () => {
  // The page's bulbs (`reflectionUnderJitterPage.ts`): 1.8707 pixels wide, from these columns at their front face. An image samples
  // a pixel at its centre moved by its jitter and covers it where that sample falls on the bulb: one column or two in each image,
  // which ones moved by the jitter; two rows of them here.
  const lefts = [9.6522, 28.3585, 65.7709, 84.4771]
  const WIDTH = 1.8707
  const rows = [22, 23]
  const offset = (sample: number) => taaJitter(sample, new Float64Array(2))[0]!
  const covered = (left: number, sample: number) =>
    [-1, 0, 1, 2, 3]
      .map((k) => Math.floor(left) + k)
      .filter((c) => c + 0.5 + offset(sample) >= left && c + 0.5 + offset(sample) < left + WIDTH)
  let found = 0,
    shown = 0,
    alone = 0
  for (const left of lefts)
    for (let image = 1; image <= TAA_SAMPLES; image++) {
      // The last image kept the bulb where its own jitter covered it; this image's march meets it in the pixels this one covers, at
      // the pixel's lower edge, where a ray from the floor below enters it.
      const run = shipped(bulbAt(covered(left, image - 1), rows))
      for (const column of covered(left, image))
        for (const row of rows) {
          const place = at([column + 0.5, row + 0.98])
          const answer = run.reflectionPastShown(place, 0.5, THICKNESS)
          found++
          if (answer.shown && bulbAt(covered(left, image - 1), rows)(...answer.texel) === BULB)
            shown++
          if (run.reflectionPastAgrees(place, 0.5, THICKNESS)) alone++
        }
    }
  // 82 columns over the eleven images of the four bulbs, two rows each.
  assert.equal(found, 164)
  assert.equal(shown, found, `${shown} of ${found} hits shown`)
  // The texel the hit was found in alone shows the bulb in the last image for 108 of them: the light the floor lost.
  assert.equal(alone, 108, `${alone} of ${found} by the texel alone`)
})
