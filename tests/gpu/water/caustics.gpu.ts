// The caustics on the device a page is granted (`causticsPage.ts`), each image read against the same instant without them:
// moving waves draw a pattern on the floor, the floor's mean light stays, the shadow of a beam above the water stays dark,
// the pattern moves with the waves, and a flat surface changes no pixel. Then what their passes cost at 4112 × 2288, printed.
// With `TRILLION3D_CAUSTICS_SHOTS` naming a folder, each image is written there as PNG.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { Image } from '../world/appendProof.ts'
import type { cost, run } from './causticsPage.ts'

const PAGE = resolve(import.meta.dirname, 'causticsPage.ts')
/** What the floor's mean light may move by, and what a texel's light must move by, on the root mean square, to be a pattern. */
const MEAN_TOLERANCE = 0.05
const PATTERN = 0.15

/** The linear light of each pixel of `image`, from its green channel. */
const lightOf = ({ body }: Image) =>
  Float64Array.from({ length: body.length / 4 }, (_, k) => srgbToLinear(body[k * 4 + 1]! / 255))

const mean = (values: ArrayLike<number>) => {
  let sum = 0
  for (let k = 0; k < values.length; k++) sum += values[k]!
  return sum / values.length
}

/** What the pattern does to each lit pixel of the floor: its light over its light without, one in the shadow. */
function sharesOf(without: Image, laid: Image) {
  const from = lightOf(without),
    to = lightOf(laid)
  const lit = mean(from) / 2
  return to.map((value, k) => (from[k]! > lit ? value / from[k]! : 1))
}

/** The root mean square of `a` against `b`. */
const apart = (a: Float64Array, b: (k: number) => number) =>
  Math.sqrt(mean(a.map((value, k) => (value - b(k)) ** 2)))

/** The images of a run written to the folder asked for, none without one. */
function shoot(name: string, { body, w, h }: Image) {
  const folder = process.env.TRILLION3D_CAUSTICS_SHOTS
  if (!folder) return
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${name}.png`), encodePng(w, h, body, true))
}

test('waves draw a moving pattern of light on the floor, its mean and the shadows kept; a flat surface changes nothing', async () => {
  const result = (await runPageProof(PAGE, 'caustics', 'run')) as PageProofResult &
    Awaited<ReturnType<typeof run>>
  assertSoundProof(result)
  const { instants, flatWater } = result
  instants.forEach(({ without, laid }, k) => {
    shoot(`instant-${k}-without`, without)
    shoot(`instant-${k}-laid`, laid)
  })
  const shares = instants.map(({ without, laid }) => sharesOf(without, laid))
  const readings = instants.map(({ without, laid }, k) => {
    const from = lightOf(without),
      to = lightOf(laid)
    // The darkest pixels are the beam and its shadow.
    const dark = [...from.keys()].filter((at) => from[at]! < mean(from) * 0.1)
    return {
      mean: mean(to) / mean(from),
      pattern: apart(shares[k]!, () => 1),
      moved: k ? apart(shares[k]!, (at) => shares[k - 1]![at]!) : null,
      dark: dark.length / from.length,
      darkMoved: maxOf(dark.map((at) => Math.abs(to[at]! - from[at]!))),
    }
  })
  console.log(JSON.stringify(readings, null, 2))
  for (const [k, { mean, pattern, moved, dark, darkMoved }] of readings.entries()) {
    assert.ok(pattern > PATTERN, `instant ${k}: a pattern (${pattern})`)
    assert.ok(Math.abs(mean - 1) < MEAN_TOLERANCE, `instant ${k}: the mean light kept (${mean})`)
    assert.ok(moved === null || moved > PATTERN, `instant ${k}: the pattern moved (${moved})`)
    assert.ok(dark > 0.01, `instant ${k}: the beam and its shadow are there (${dark})`)
    assert.ok(darkMoved < 0.02, `instant ${k}: the shadow stays dark (${darkMoved})`)
  }
  assert.ok(flatWater.laid.body.equals(flatWater.without.body), 'a flat surface changes no pixel')
})

test('what the caustics cost at 4112 × 2288, with and without', async () => {
  const result = (await runPageProof(PAGE, 'causticsCost', 'cost')) as PageProofResult &
    Awaited<ReturnType<typeof cost>>
  assertSoundProof(result)
  console.log(JSON.stringify(result.rounds, null, 2))
  for (const { caustics, passMs } of result.rounds)
    assert.equal(passMs !== null, caustics, 'timed where they are on, none where they are off')
})
