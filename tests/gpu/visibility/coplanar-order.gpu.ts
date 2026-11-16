// #1586: two objects laid in one plane show one winner (`placement/coplanar/`). Two sheets crossed in one plane
// (`coplanarOrderPage.ts`), square-on and oblique, drawn by the hardware raster and by the software one, on the 64-bit atomic
// path and without it: with equal `renderOrder` the later placed sheet takes every pixel both cover, with the earlier's order
// higher the earlier takes them all, and a sub-pixel move of the camera changes no winner; `world.raycast` names the same sheet
// at every point of the overlap; in the imprints' atlas, the texels the two orders tell apart are the upper sheet's on every one,
// alike over two captures. Prints each world's counts and the digest of all its readings (a mutant's must differ).
//
//   node bench/dawn/proofs.ts tests/gpu/visibility/coplanar-order.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { CoplanarCase, CoplanarReading } from './coplanarOrderPage.ts'

const TILTS: [number, number][] = [
  [0.2, 0.4],
  [0.52, 0.35],
]
/** Each path, cut and tilt, with equal orders then the earlier's higher: the later's sheet, then the earlier's, on top. At the
 *  second tilt the later sheet takes the row of a mesh removed after the earlier was placed: its rank under the earlier's, its
 *  serial after — the serial decides, never the row. */
const CASES: CoplanarCase[] = [true, false].flatMap((wide) =>
  [false, true].flatMap((fine) =>
    TILTS.flatMap((tilt) =>
      [
        [0, 0],
        [1, 0],
      ].map((orders) => ({
        wide,
        fine,
        tilt,
        orders: orders as [number, number],
        reused: tilt === TILTS[1],
      })),
    ),
  ),
)
/** The fewest overlap pixels a world must hold for its count to prove anything. */
const LEAST_OVERLAP = 1500

test('two sheets of one plane: the upper takes every overlap pixel, the pick and the imprints, under sub-pixel moves', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'coplanarOrderPage.ts'),
    'visibilityCoplanarOrder',
  )) as typeof import('./coplanarOrderPage.ts')
  const errors: string[] = []
  const readings: CoplanarReading[] = await runOnDawn(page.run, CASES, errors)
  assert.deepEqual(errors, [])
  const digest = createHash('sha256')
  CASES.forEach((c, k) => {
    const r = readings[k]
    const upper = c.orders[0] > c.orders[1] ? 1 : 2
    const name = `${c.wide ? 'wide' : 'narrow'} ${c.fine ? 'software' : 'hardware'} tilt ${c.tilt} orders ${c.orders}${c.reused ? ' reused row' : ''}`
    const counts = r.winners.map((w) => [1, 2, 3].map((v) => w.filter((x) => x === v).length))
    let changed = 0
    for (let i = 0; i < r.winners[0].length; i++)
      if (r.winners[0][i] && r.winners[1][i] && r.winners[0][i] !== r.winners[1][i]) changed++
    const picks = ['earlier', 'later'].map((n) => r.picks.filter((p) => p === n).length)
    console.log(JSON.stringify({ name, wide: r.wide, counts, changed, picks }))
    digest.update(JSON.stringify([r.winners, r.picks, r.atlas]))
    assert.equal(r.wide, c.wide, `${name}: the device's path`)
    for (const [earlier, later, neither] of counts) {
      assert.ok(earlier + later >= LEAST_OVERLAP, `${name}: ${earlier + later} overlap pixels`)
      assert.equal(upper === 1 ? later : earlier, 0, `${name}: pixels to the lower sheet`)
      assert.equal(neither, 0, `${name}: overlap pixels showing neither`)
    }
    assert.equal(changed, 0, `${name}: winners a sub-pixel move changed`)
    assert.deepEqual(picks, upper === 1 ? [64, 0] : [0, 64], `${name}: the picks`)
    assert.deepEqual(r.atlas[0], r.atlas[1], `${name}: the atlas over two captures`)
  })
  // The imprints: where the two orders' atlases differ, each shows its upper sheet on every texel.
  for (let k = 0; k < CASES.length; k += 2) {
    const [laterUp, earlierUp] = [readings[k].atlas[0], readings[k + 1].atlas[0]]
    let differ = 0,
      wrong = 0
    for (let i = 0; i < laterUp.length; i++) {
      if (laterUp[i] === earlierUp[i]) continue
      differ++
      if (laterUp[i] !== 2 || earlierUp[i] !== 1) wrong++
    }
    console.log(JSON.stringify({ atlas: k / 2, differ, wrong }))
    assert.ok(differ > 0, `atlas ${k / 2}: the orders tell no texel apart`)
    assert.equal(wrong, 0, `atlas ${k / 2}: texels not the upper sheet's`)
  }
  console.log(`digest ${digest.digest('hex')}`)
})

test('a sheet slid along a wall of its plane shows whole in every frame of every step: on, across and off the wall', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'coplanarOrderPage.ts'),
    'visibilityCoplanarOrder',
  )) as typeof import('./coplanarOrderPage.ts')
  const errors: string[] = []
  const steps: { at: number; frames: number; mover: number; through: number }[] = await runOnDawn(
    page.mover,
    24,
    errors,
  )
  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify({ mover: steps.map((s) => [s.at.toFixed(2), s.frames, s.mover, s.through]) }),
  )
  // The frames between two held images were read too: a move draws some before the image holds.
  assert.ok(
    steps.reduce((sum, s) => sum + s.frames, 0) > steps.length,
    'only held images were read',
  )
  for (const s of steps) {
    assert.ok(s.mover > 400, `at ${s.at}: ${s.mover} mover pixels`)
    assert.equal(s.through, 0, `at ${s.at}: the wall shows through the mover`)
  }
})
