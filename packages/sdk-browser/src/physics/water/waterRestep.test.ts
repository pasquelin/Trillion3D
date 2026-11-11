// The worker's water across a fixed step written live (`restep`): its waves run on from the time
// they stood at the step the change came at, at the new step — the page's reckoning of the same
// (`sessionControls.ts`, `setStep`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { JoltModule } from '../joltModule.ts'
import { createWaterStep } from './water.ts'

/** A module that steps nothing and finds no piece in the water: the waves alone move. */
const jolt = {
  water: () => new Uint32Array(0),
  planes: () => new Uint32Array(0),
  step: () => 0,
} as unknown as JoltModule

/** The surface's height at (3, 2) after one step from the page's step `index` by `dt`, its water
 *  set at step 0 and, where given, its step changed from `was` to `dt` at `at`. */
function surfaceAfter(index: number, dt: number, change?: { at: number; was: number }) {
  const water = createWaterStep()
  water.set(
    { level: 1, waves: [{ direction: [1, 0.5], wavelength: 7, amplitude: 0.5, steepness: 0.5 }] },
    0,
  )
  if (change) water.restep(change.at, change.was, dt)
  water.step(jolt, null, dt, index)
  return water.surface(3, 2)!
}

test('the waves run on unbroken across a fixed step written live', () => {
  // 3 steps of 1/60 s, then 3 of 1/120 s: 0.075 s, as 9 steps of 1/120 s from the start.
  const changed = surfaceAfter(6, 1 / 120, { at: 3, was: 1 / 60 })
  assert.ok(Math.abs(changed - surfaceAfter(9, 1 / 120)) < 1e-9, `${changed}`)
  assert.notEqual(changed, surfaceAfter(6, 1 / 120), 'not the time it would stand at unchanged')
})
