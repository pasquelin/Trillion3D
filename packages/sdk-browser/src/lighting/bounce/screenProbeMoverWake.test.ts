// The wake of a mover (#1598, `moverLevelWgsl.ts`, the still track): a probe of the back wall half a metre behind the colour-bounce room's
// column, its directions of a reddish still light drawn by a ray an image or none, the column sliding past at 3 cm and at 18 cm an image.
// The level it measures while the column passes is the true one — the column's light less the still light of the directions it covers —,
// image after image: each direction keeps, while the column is near, the still light it showed before, never the column's light that lands
// in it; and the image the column leaves a direction, the history holds that direction's still light again, not the column's nor another
// direction's: nothing stays where it was, no grain of one image's ray.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { PROBE_LEVEL_WORDS } from './screen/moverLevelWgsl.ts'
import { MOVER_LIGHT_WORDS } from './screen/moversWgsl.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { clusters, COLUMN, moverBits } from './moverBoxes.fixture.ts'

const filter = probeFilterShader(8, [4, 2])
const WALL = { P: [0, 0.75, -2.25], depth: 4, N: [0, 0, 1], speed: 0, foliage: false, hair: false }
/** The column's light, blue, its low z face's the wall's probe meets; the still light of texel (x, y), reddish, its code. */
const R = [0.125, 0.125, 0.75]
const still = (t: number) => [0.4 + (0.2 * (t % 8)) / 7, 0.25, 0.2]
const CODE = 100
const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!

type Track = { light: number[]; code: number; images: number }
type Run = {
  spLevelTexel: (p: object, px: number[], t: number[], i: number, fresh: number[]) => Track
  spCoverCandidates: (P: number[], t: number[], shift: number[]) => number
  spCoverLight: (p: object, t: number[], mask: number, shift: number[], b: number[]) => number[]
}

/** The column `dx` along x from its place, as the list holds it. */
const columnAt = (dx: number) => ({
  low: [COLUMN.low[0]! + dx, COLUMN.low[1]!, COLUMN.low[2]!],
  high: [COLUMN.high[0]! + dx, COLUMN.high[1]!, COLUMN.high[2]!],
})

/** The column slid to x = 1.2 by `step` an image past the wall's probe — from 1.2 m to its left, 2.4 m at the faster step, so the probe's
 *  directions have their images before it comes —, the probe's history holding its still light drawn once where the slide starts: each image,
 *  the level the probe measures against the true one (the still light known), and the still track the history holds of each direction the
 *  image the column leaves it. */
function slide(step: number) {
  let seed = 1598
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32
  const drawn = (light: number[]) => light.map((x) => x * (1 + 0.3 * (2 * next() - 1)))
  const light = new Array<number>(MOVER_LIGHT_WORDS).fill(0)
  R.forEach((x, k) => (light[4 * 8 + 2 * k] = Math.round(x * 2 ** 20)))
  light[4 * 8 + 6] = 2 ** 20
  const probeLevels = new Array<number>(PROBE_LEVEL_WORDS).fill(0)
  // The probe's light of its rays that met no mover: what a direction no history knows would take, far from any still light here.
  for (let k = 0; k < 3; k++) probeLevels[5 + k] = bits(9)
  let history: number[][] = []
  const errors: number[][] = [],
    truths: number[][] = [],
    wake: { t: number; light: number[] }[] = []
  const wasNear = new Set<number>()
  for (let image = 0, dx = step > 0.1 ? -2.4 : -1.2; dx <= 1.2; image++, dx += step) {
    const run = shaderRun<Run>(filter, ['spLevelTexel', 'spCoverCandidates', 'spCoverLight'], {
      sp: { mode: [0, 0, F.moverLevel, 0], size: [64, 64, 16, 40], ...moverBits },
      view: { display: [0, 0, 0, 0] },
      moverList: clusters([columnAt(dx)]),
      moverLightIn: light,
      probeLevels,
      spMaxRay: () => 1,
      spHistoryTile: () => [0.5, 0.5, 1],
      spHistoryNeighbour: () => [0, 0],
      spHistoryOnPlane: () => true,
      // The probes' radiance history the track reads (`historyRadiance`), its texels the last image's written ones.
      historyRadiance: {},
      textureLoad: (_texture: object, at: number[]) => history[at[1]! * 8 + at[0]!],
    })
    const near = (t: number) => run.spCoverCandidates(WALL.P, [t % 8, t >> 3], [0, 0, 0])
    // The history where the slide starts: each direction's still light drawn once.
    if (image === 0)
      history = Array.from({ length: 64 }, (_, t) => [...drawn(still(t)), CODE * 8 + 1])
    for (let k = 8; k < 14; k++) probeLevels[k] = 0
    const truth = [0, 0, 0]
    const kept = Array.from({ length: 64 }, (_, t) => {
      const mask = near(t)
      // A ray of this image fell in the direction or none (the code 0); near the column, the column's light lands in it.
      const fresh = mask ? [...R, CODE] : next() < 0.3 ? [0, 0, 0, 0] : [...drawn(still(t)), CODE]
      const shown = run.spCoverLight(WALL, [t % 8, t >> 3], mask, [0, 0, 0], [...still(t), 255])
      for (let k = 0; k < 3; k++) truth[k]! += shown[k]!
      const track = run.spLevelTexel(WALL, [0, 0], [t % 8, t >> 3], 0, fresh)
      if (mask) wasNear.add(t)
      else if (wasNear.delete(t) && dx > -0.2) wake.push({ t, light: track.light })
      return [...track.light, track.code * 8 + track.images]
    })
    history = kept
    const level = [0, 1, 2].map((k) => (probeLevels[8 + k]! - probeLevels[11 + k]!) / 2 ** 24)
    // Read once the directions the column comes near had their images.
    if (dx > -0.2) {
      errors.push(level.map((x, k) => x - truth[k]! / 64))
      truths.push(truth.map((x) => x / 64))
    }
  }
  return { errors, truths, wake }
}

for (const step of [0.03, 0.18])
  test(`at ${step * 100} cm an image, the level the wall’s probe measures is the true one image after image, and the direction the column leaves holds its still light again`, () => {
    const { errors, truths, wake } = slide(step)
    const most = maxOf(truths.flat().map(Math.abs))
    const squares = errors.flat().reduce((sum, e) => sum + e * e, 0) / errors.flat().length
    assert.ok(
      Math.sqrt(squares) < 0.03 * most,
      `the level's deviation ${Math.sqrt(squares) / most} of its most`,
    )
    assert.ok(maxOf(errors.flat().map(Math.abs)) < 0.08 * most, 'no image far from the truth')
    assert.ok(wake.length > 10, `${wake.length} directions left`)
    for (const { t, light } of wake)
      light.forEach((x, k) =>
        assert.ok(Math.abs(x / still(t)[k]! - 1) < 0.4, `texel ${t}: ${light} for ${still(t)}`),
      )
  })
