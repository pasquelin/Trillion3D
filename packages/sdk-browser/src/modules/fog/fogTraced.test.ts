// The lights the fog's volume traces by rays: nothing is traced in an image whose scene trace hold was
// dropped, nor while the lights are off (`lampsOn`): the light buffer then holds none.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VolumetricFogValues } from '../../../../sdk-core/src/contracts/volumetricFogOptions.ts'
import { createMaskHold } from '../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { writeFogTracedLights } from './fogTraced.ts'

test('a hold dropped leaves the fog untraced for the image: no kernel, no lights named, nothing thrown', () => {
  const hold = createMaskHold()
  hold.dispose()
  const rt = {
    run: { frame: 5 },
    lights: { lampsOn: true, pagedShadow: { state: { maps: { shadows: {} } } } },
    surfaceAtlas: { lighting: { sceneTrace: { maskHold: hold }, rays: { frame: 5 } } },
  } as unknown as WebgpuPagesRuntime
  const into = {
    tracedLights: undefined,
    tracedOwners: undefined,
    tracedWords: 7,
    rays: undefined,
    tracedKernel: undefined,
  }
  writeFogTracedLights(
    rt,
    {} as GPUDevice,
    { volumetricFogTracedLightInjection: true } as VolumetricFogValues,
    into,
  )
  assert.equal(into.tracedWords, 0)
  assert.equal(into.rays, undefined)
  assert.equal(into.tracedKernel, undefined)
  assert.equal(into.tracedLights, undefined)
})

test('the lights off, the fog traces none of them: no light named, its pass not asked', () => {
  let asked = 0
  const rt = {
    run: { frame: 5 },
    lights: { lampsOn: false, pagedShadow: { state: { maps: { shadows: {} } } } },
    surfaceAtlas: {
      lighting: {
        sceneTrace: { maskHold: { use: () => void asked++ } },
        rays: { frame: 5 },
      },
    },
  } as unknown as WebgpuPagesRuntime
  const into = {
    tracedLights: undefined,
    tracedOwners: undefined,
    tracedWords: 7,
    rays: undefined,
    tracedKernel: undefined,
  }
  writeFogTracedLights(
    rt,
    {} as GPUDevice,
    { volumetricFogTracedLightInjection: true } as VolumetricFogValues,
    into,
  )
  // Was: the pass asked of the scene trace's hold, and the lamps and spots named, for lights the buffer holds none of.
  assert.equal(asked, 0, 'its pass not asked')
  assert.equal(into.tracedWords, 0)
  assert.equal(into.rays, undefined)
})
