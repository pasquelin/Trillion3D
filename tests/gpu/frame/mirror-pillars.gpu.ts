// Pillars across a mirror (`mirrorPillarsPage.ts`): a planar mirror's image cuts every shape at its
// plane — an opaque pillar, a transparent one and a column of particles, each sunk under the plane and
// standing over it —, read pixel by pixel against a twin world with no mirror, where each shape is
// seen over its foot: no pixel of a shape's colour is added on the floor behind its foot (its sunk
// part reflected), some are in front of it (its standing part reflected). On the device as it is (`clip-distances` where it grants it) and with that
// feature taken off its device (each pixel cut instead), the camera still, moving slowly and very fast.
//
//   node bench/dawn/proofs.ts tests/gpu/frame/mirror-pillars.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof } from '../../kit/device/enginePageProof.ts'
import type { run } from './mirrorPillarsPage.ts'

/** What the page reads (`run`), each way its readings or the error that stopped it. */
type Readings = Awaited<ReturnType<typeof run>>
type Way = Exclude<Readings['device'], { error: string }>

let readings: Readings
const read = async () =>
  (readings ??= (await runPageProof(
    resolve(import.meta.dirname, 'mirrorPillarsPage.ts'),
    'mirrorPillars',
  )) as unknown as Readings)

/** The readings of `name`, printed, refused where it failed. */
async function wayOf(name: keyof Readings) {
  const got = (await read())[name]
  console.log(name, JSON.stringify(got))
  assert.ok(!('error' in got), `${name}: ${'error' in got ? got.error : ''}`)
  return got as Way
}

/** Every pose of every regime of `way`: no sunk part reflected, every standing part reflected. */
function assertCut(name: string, way: Way) {
  for (const [world, holds] of Object.entries(way.held))
    assert.ok(holds, `${name}: the world ${world} holds`)
  assert.equal(Object.keys(way.held).length, 4, `${name}: the four worlds read`)
  for (const [regime, poses] of Object.entries(way.regimes))
    poses.forEach((counts, k) => {
      for (const [colour, { sunk, standing, seen }] of Object.entries(counts)) {
        // What the mirror must reflect is drawn: the shape itself, seen in the twin over its foot.
        assert.ok(seen > 0, `${name}, ${regime} ${k}: ${colour} shape not drawn in the twin`)
        assert.equal(sunk, 0, `${name}, ${regime} ${k}: ${colour} sunk part reflected, ${sunk} px`)
        assert.ok(standing > 0, `${name}, ${regime} ${k}: ${colour} standing part not reflected`)
      }
    })
}

test('a mirror cuts an opaque, a transparent and a particle pillar at its plane on the device as it is, still, moving and fast', async () => {
  const way = await wayOf('device')
  console.log(`device cuts by clip-distances: ${way.clipDistances}`)
  assertCut('device', way)
})

test('with clip-distances taken off its device, the mirror cuts each pixel instead, still, moving and fast', async () => {
  const way = await wayOf('fallback')
  assert.equal(way.clipDistances, false, 'the feature is off on that device')
  assertCut('fallback', way)
})
