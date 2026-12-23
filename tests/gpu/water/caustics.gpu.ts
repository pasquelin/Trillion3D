// The caustics on the device a page is granted (`causticsPage.ts`), each image read against the same instant without them
// (`causticsReading.ts`): the sun casts its shadow on the floor, images laid a pattern into it, the floor's mean light and
// that shadow stay, the pattern moves with the waves, and a flat surface changes nothing; the
// same of a calm water's fine ripples. Then what their passes cost at
// 4112 × 2288, printed. With `TRILLION3D_CAUSTICS_SHOTS` naming a folder, each image is written there as PNG.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import {
  CAUSTIC_QUADS,
  CAUSTIC_SLICES,
  CAUSTIC_WINDOWS,
} from '../../../packages/sdk-browser/src/modules/water/kit.fixture.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import type { Image } from '../world/appendProof.ts'
import { failuresOf, readInstants } from './causticsReading.ts'
import type { run as alone } from './causticsAlonePage.ts'
import type { cost, run } from './causticsPage.ts'

const PAGE = resolve(import.meta.dirname, 'causticsPage.ts')
const ALONE = resolve(import.meta.dirname, 'causticsAlonePage.ts')
/** The most the caustics may take of an image, milliseconds. */
const BUDGET = 0.3
/** The same over a floor that crosses every depth the map is drawn at. */
const BUDGET_EVERY_DEPTH = 0.6
/** The channels two worlds opened apart on the same flat water may round one level apart, neither with the caustics: 17 measured
 *  among six worlds. A pattern laid would move thousands. */
const FLAT_NOISE = 64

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
  const { instants, flatWater, ripples, calm } = result
  instants.forEach(({ without, laid }, k) => {
    shoot(`instant-${k}-without`, without.image)
    shoot(`instant-${k}-laid`, laid.image)
  })
  ripples.forEach(({ without, laid }, k) => {
    shoot(`ripples-${k}-without`, without.image)
    shoot(`ripples-${k}-laid`, laid.image)
  })
  const rippled = readInstants(ripples)
  console.log(JSON.stringify({ rippled }, null, 2))
  const readings = readInstants(instants)
  console.log(JSON.stringify(readings, null, 2))
  assert.deepEqual(failuresOf(readings), [])
  assert.deepEqual(
    failuresOf(rippled),
    [],
    'the ripples of a calm water alone draw it, and slide it',
  )
  assert.ok(
    !ripples[1]!.without.image.body.equals(calm.image.body),
    'the ripples turn the surface: the floor seen through it bends',
  )
  assert.equal(calm.laid, 0, 'nothing is laid under a calm water without them')
  assert.equal(flatWater.laid.laid, 0, 'nothing is laid under a flat surface')
  shoot('flat-without', flatWater.without.image)
  shoot('flat-laid', flatWater.laid.image)
  const plain = flatWater.without.image.body,
    apart = flatWater.laid.image.body.map((value, at) => Math.abs(value - plain[at]!))
  const channels = apart.filter((step) => step).length,
    most = maxOf(apart)
  assert.ok(
    most <= 1 && channels <= FLAT_NOISE,
    `a flat surface changes no more than a second world does: ${channels} channels, ${most} at most`,
  )
})

test('alone on the device, the caustics of an image keep to their budget', async () => {
  const result = (await runPageProof(ALONE, 'causticsAlone')) as PageProofResult &
    Awaited<ReturnType<typeof alone>>
  assertSoundProof(result)
  console.log(JSON.stringify({ alone: result }, null, 2))
  const { waves, rippled, everyDepth } = result
  // The least of many short series: another program on the device can only lengthen one, never shorten it.
  for (const [of, { least }] of Object.entries({ waves: waves!, rippled: rippled! }))
    assert.ok(least > 0 && least <= BUDGET, `${of}: ${least} ms`)
  assert.equal(
    everyDepth!.triangles,
    2 * CAUSTIC_QUADS ** 2 * CAUSTIC_SLICES.length * CAUSTIC_WINDOWS,
    'every slice of both windows drawn',
  )
  const { least } = everyDepth!
  assert.ok(least > 0 && least <= BUDGET_EVERY_DEPTH, `every depth: ${least} ms`)
})

test('what the caustics cost at 4112 × 2288, with and without', async () => {
  const result = (await runPageProof(PAGE, 'causticsCost', 'cost')) as PageProofResult &
    Awaited<ReturnType<typeof cost>>
  assertSoundProof(result)
  console.log(JSON.stringify(result, null, 2))
  for (const { kind, caustics, sampled, passMs, spanMs } of result.rounds) {
    assert.ok(sampled, 'the round has times')
    for (const [pass, ms] of Object.entries(passMs))
      assert.equal(
        ms !== null,
        caustics,
        `${pass}: timed where they are on, none where they are off`,
      )
    for (const [pass, ms] of Object.entries(spanMs))
      assert.equal(
        (ms ?? 0) > 0,
        caustics,
        `${kind}, ${pass}: ${ms} ms, a pass that ran nothing proves no cost`,
      )
  }
})
