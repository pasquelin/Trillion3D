// The screen traces keep their light under the image's pre-exposure (#1679): the rays' answers, the reflections and their history, the
// indirect light and the denoiser's history, as the view probes keep theirs, so that their half floats do not clip a bright light.
import test from 'node:test'
import assert from 'node:assert/strict'
import { STILL } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { screenSpaceExposure } from './stage.ts'
import { scope, temporalFiltered } from './screenSpaceRun.fixture.ts'

test('the held image’s light and the histories are brought to this image’s pre-exposure, and the luma weight weighs the scene’s light', () => {
  const exposure = screenSpaceExposure({ now: 1e-3, previous: 4e-3 }, 2e-3)
  assert.equal(exposure.now, 1e-3)
  assert.equal(exposure.held, 1e-3 / 2e-3, 'the held image, lit at 2e-3')
  assert.equal(exposure.history, 1e-3 / 4e-3, 'the history, written at the image before')
  assert.equal(exposure.weight, 1 / 1e-3)
  const still = screenSpaceExposure({ now: 0.5, previous: 0.5 }, 0.5)
  assert.deepEqual([still.held, still.history], [1, 1], 'the same pre-exposure: as it was')
})

test('a reflection brighter than the half floats hold keeps its light through the temporal filter, and the filter blends as it did on the scene’s light', () => {
  // A red face under a bright sky: 193000 as the scene's light, past the half float's greatest (65504).
  const scene = 193000
  const run = (now: number) => {
    const exposure = screenSpaceExposure({ now, previous: now }, now)
    const at = scope(STILL, 0, {
      temporal: [0, 0, exposure.history, 0],
      blur: [1, 0, exposure.weight, 0],
    })
    // The new reflections and the history, both under the pre-exposure: the history half the new light.
    return temporalFiltered(at, () => [scene * now, 0, 0, 1], [0.5 * scene * now, 0, 0, 1])
  }
  const kept = run(1e-3)
  assert.ok(kept[0]! < 65504, `kept under the half floats’ greatest: ${kept}`)
  // The filter weighs the scene's light whatever the pre-exposure: the same light at another, pre-exposed by it.
  const other = run(1e-2)
  const scale = (v: number[], now: number) => v[0]! / now
  assert.ok(
    Math.abs(scale(kept, 1e-3) - scale(other, 1e-2)) <= 1e-4 * scale(other, 1e-2),
    `${scale(kept, 1e-3)} and ${scale(other, 1e-2)} as the scene's light`,
  )
  assert.ok(scale(kept, 1e-3) > 0.5 * scene, `the light kept: ${scale(kept, 1e-3)}`)
})
