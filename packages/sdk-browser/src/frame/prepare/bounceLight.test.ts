// What the bounce lights a world with (`bounceHasLight`): a lamp, a sky light that lights it, or a surface that gives light.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { bounceHasLight } from './lit.ts'

/** A runtime of `lamps` lamps, shining (its settings the defaults), no sky, whose census says whether a surface gives light
 *  (`lights`). */
const world = (lamps: number, lights: boolean | undefined) =>
  ({
    context: {},
    bounce: { reason: null, probes: undefined },
    lights: { store: { count: lamps, simple: { count: 0 } } },
    views: { active: { overrides: { cubeCapture: false, skyLighting: true } } },
    vis: { shadeCensus: lights === undefined ? undefined : { lights } },
    // No device: before any first image, the sky shown (`skyShown`).
    gpu: {},
  }) as unknown as WebgpuPagesRuntime

test('a world lit by its emissive surfaces alone has what the bounce lights it with', () => {
  assert.equal(bounceHasLight(world(0, false)), false)
  assert.equal(bounceHasLight(world(0, undefined)), false)
  assert.equal(bounceHasLight(world(0, true)), true)
  // A lamp lights it whatever the census.
  assert.equal(bounceHasLight(world(1, false)), true)
})
