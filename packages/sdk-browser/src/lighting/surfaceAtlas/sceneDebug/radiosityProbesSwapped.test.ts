// The spheres at the radiosity's probes (`radiosityProbes.ts`), a debug view, hold no frame while
// their listing and draw compile after the session's first image: the view is drawn without them,
// a page's read waits for them and their landing draws a view at rest again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice } from '../../deferred/gatedDevice.fixture.ts'
import { noteFirstImage, pipelinesCompiling, swapsSettled } from '../../deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createRadiosityProbes } from './radiosityProbes.ts'
import type { SceneDebug } from './views.ts'

test("the radiosity's spheres compiling hold no frame: drawn without them, a page's read waits for them, their landing draws the view again", async () => {
  installGpuGlobals()
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const told: number[] = []
  const rt = {
    surfaceAtlas: {
      settings: { surfaceAtlasRadiosity: true },
      lighting: { resources: {}, begun: true },
      atlases: {},
      tables: { buffer: {} },
      cache: { pages: [{}] },
    },
    gpu: {
      depthView: {},
      deferred: {
        uniform: {},
        toneLut: { reading: {}, view: () => ({}), sampler: {}, baked: false },
      },
    },
    run: { gate: { resourcesChanged: (cause: number) => void told.push(cause) } },
  } as unknown as WebgpuPagesRuntime
  const probes = createRadiosityProbes(device)
  const encode = () =>
    probes.encode(
      rt,
      device.createCommandEncoder(),
      {} as GPUTextureView,
      [32, 32],
      new Float32Array(16),
      {} as SceneDebug,
    )
  assert.equal(encode(), false, 'compiling: the view drawn without the spheres')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  assert.equal(encode(), false)
  assert.equal(
    pipelinesCompiling(device),
    false,
    'asked again by the next image: still no frame held',
  )
  for (let tries = 0; tries < 5 && swapsSettled(device); tries++) await land()
  assert.equal(swapsSettled(device), undefined, 'landed: nothing left for a read to wait for')
  assert.ok(told.length > 0, 'their landing draws the view again')
  assert.ok(
    told.every((cause) => cause === CAUSE.programLanded),
    'told as programs landed',
  )
})
