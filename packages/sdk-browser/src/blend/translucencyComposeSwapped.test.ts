// The translucency's composition (`translucencyCompose.ts`) is swapped in after the session's first
// image: no frame is held while its pair compiles — the layers stay unsettled and nothing is
// composed —, a page's read waits for it, and its landing draws a view at rest again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice } from '../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
} from '../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { composePipelinesOf, composeTranslucency } from './translucencyCompose.ts'

test("the translucency's composition compiling holds no frame: nothing composed, a page's read waits for it, its landing draws the view again", async () => {
  installGpuGlobals()
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const told: number[] = []
  const rt = {
    gpu: { translucency: { phase: 'drawn' } },
    run: { gate: { resourcesChanged: (cause: number) => void told.push(cause) } },
    context: {},
  } as unknown as Pick<WebgpuPagesRuntime, 'gpu' | 'run' | 'context'>
  // Two views: the scale and add pair of two targets, whether or not the device grants dual-source blending.
  const onto = [{} as GPUTextureView, {} as GPUTextureView]
  const compose = () => composeTranslucency(rt, device, device.createCommandEncoder(), onto)
  assert.equal(compose(), 0, 'compiling: nothing composed')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(swapsSettled(device), "a page's read waits for it")
  assert.equal(compose(), 0)
  assert.equal(
    pipelinesCompiling(device),
    false,
    'asked again by the next image: still no frame held',
  )
  const [, , scale, add] = composePipelinesOf(device, false)
  for (let tries = 0; tries < 5 && !(scale!.ready && add!.ready); tries++) await land()
  await land()
  assert.ok(scale!.ready && add!.ready, 'the pair landed')
  assert.ok(told.length > 0, 'its landing draws the view again')
  assert.ok(
    told.every((cause) => cause === CAUSE.programLanded),
    'told as programs landed',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})
