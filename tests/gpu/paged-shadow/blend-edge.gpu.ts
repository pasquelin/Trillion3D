// A blended surface's trace answers a window from the shadow pool's edge bounds only where the sixteen taps would answer the
// same, to the bit (`shadowTraceWgsl.ts`, `pagedShadowFragmentTraceWgsl`; `traceFilteredWgsl.ts`, `pagedShadowPcfEdge`): the bounds are the
// pool's, a tile of a page's texels each, so they hold for a fragment in front of the opaque depth as for an opaque pixel. The
// penumbra scene's blended receiver, behind a pane (the front layer reads its suns' shadow projected, and traces none), traced under the sun's filtered read, held: with the engine's test its image is the
// taps' alone pixel for pixel, the same as a second device's with the test (the floor), and the answers swapped move pixels
// — the test answered them. The layouts made must hold the bounds for the blends' fragment stage (`holdsShadowEdges`).
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/blend-edge.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof } from '../../kit/device/enginePageProof.ts'
import type { EdgeShot, EdgeShots } from './blendEdgePage.ts'

/** The page's shots (`EDGE_SHOTS`), named here: the page is loaded by the proof's runner, never imported. */
const SHOTS: readonly EdgeShot[] = ['test', 'again', 'taps', 'flip']

/** The pixels two images differ at, four bytes a pixel. */
const apart = (a: number[] = [], b: number[] = []) => {
  let pixels = 0
  for (let i = 0; i < Math.max(a.length, b.length); i += 4)
    if ([0, 1, 2, 3].some((c) => a[i + c] !== b[i + c])) pixels++
  return pixels
}

test('a blended receiver’s trace with the edge test is the taps’ pixel for pixel, and the test answers pixels', async () => {
  const shots = (await runPageProof(
    resolve(import.meta.dirname, 'blendEdgePage.ts'),
    'blendEdge',
  )) as unknown as EdgeShots
  const { test: tested, again, taps, flip } = shots
  const reading = {
    adapter: tested.adapter,
    granted: tested.granted,
    pixels: (tested.pixels?.length ?? 0) / 4,
    floor: apart(tested.pixels, again.pixels),
    differing: apart(tested.pixels, taps.pixels),
    answered: apart(tested.pixels, flip.pixels),
  }
  console.log(JSON.stringify(reading))
  assert.deepEqual(shots.errors, [])
  for (const name of SHOTS) {
    const shot = shots[name]
    assert.equal(shot.error ?? null, null, `${name}: ${shot.error}`)
    assert.ok(shot.held && (shot.pixels?.length ?? 0) > 0, `${name}: not held`)
  }
  assert.equal(reading.granted, true, `${reading.adapter}: the blends are granted no edge bounds`)
  assert.equal(reading.floor, 0, 'two devices drawing the same programs draw the same image')
  assert.equal(reading.differing, 0, 'the edge test changes no pixel')
  // A proof by a test that never answers proves nothing.
  assert.ok(reading.answered > 0, 'no pixel answered without its taps')
})
