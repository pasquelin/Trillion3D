// The translucency's composition (`translucencyCompose.ts`) is swapped in after the session's first
// image: no frame is held while its pair compiles — the layers stay unsettled and nothing is
// composed —, a page's read waits for it, and its landing draws a view at rest again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice, tellingGate } from '../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage } from '../lighting/deferred/compileLedger.ts'
import {
  askedAgain,
  landUntil,
  swappedAfterFirstImage,
} from '../lighting/deferred/swapIn.fixture.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { composePipelinesOf, composeTranslucency } from './translucencyCompose.ts'

test("the translucency's composition compiling holds no frame: nothing composed, a page's read waits for it, its landing draws the view again", async () => {
  installGpuGlobals()
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const gate = tellingGate()
  const rt = {
    gpu: { translucency: { phase: 'drawn' } },
    run: { gate },
    context: {},
  } as unknown as Pick<WebgpuPagesRuntime, 'gpu' | 'run' | 'context'>
  // Two views: the scale and add pair of two targets, whether or not the device grants dual-source blending.
  const onto = [{} as GPUTextureView, {} as GPUTextureView]
  const compose = () => composeTranslucency(rt, device, device.createCommandEncoder(), onto)
  assert.equal(compose(), 0, 'compiling: nothing composed')
  await swappedAfterFirstImage(device, gate.told, async () => {
    askedAgain(device, compose(), 0)
    const [, , scale, add] = composePipelinesOf(device, false)
    await landUntil(land, () => scale!.ready && add!.ready)
    await land()
    assert.ok(scale!.ready && add!.ready, 'the pair landed')
  })
})
