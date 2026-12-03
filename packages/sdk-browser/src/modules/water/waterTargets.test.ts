// The water depth drawn ahead of the lights (`encodeWaterDepth`) is the sun's marking to read for the
// image it was drawn for, and no other; targets remade hold none. The targets follow the scene's depth
// whose whole extent the water's depth copies, its height as its width.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { waterDepthMarked, waterTargetsOf, type WaterTargets } from './waterTargets.ts'

installGpuGlobals()

const waterDepth = {} as GPUTextureView,
  targetsOf = () => ({ depthAheadFor: 0, views: { waterDepth } }) as unknown as WaterTargets
const runtime = (frame: number, waterTargets?: WaterTargets) =>
  ({ run: { frame }, blendState: { waterTargets } }) as unknown as WebgpuPagesRuntime

test('the water depth drawn ahead is read for its image alone', () => {
  const targets = targetsOf()
  assert.equal(waterDepthMarked(runtime(1)), undefined, 'no targets yet')
  assert.equal(waterDepthMarked(runtime(1, targets)), undefined, 'nothing drawn yet')
  targets.depthAheadFor = 4
  assert.equal(waterDepthMarked(runtime(4, targets)), waterDepth)
  assert.equal(waterDepthMarked(runtime(5, targets)), undefined, 'the next image draws again')
  assert.equal(waterDepthMarked(runtime(4, targetsOf())), undefined, 'remade targets hold none')
})

test("the targets are remade when the scene's depth changes its height alone, the render size kept", () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const depthOf = (width: number, height: number) =>
    device.createTexture({
      size: [width, height],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })
  const rt = {
    context: {},
    gpu: { targetSize: [64, 48], depthTexture: depthOf(64, 48) },
    blendState: { waterTargets: undefined },
  } as unknown as WebgpuPagesRuntime
  const first = waterTargetsOf(rt, device)
  assert.equal(waterTargetsOf(rt, device), first, 'kept while nothing moves')
  // The depth made again taller, the size the image is drawn at unmoved: the copy of its whole extent
  // would read past a water depth of the old height.
  rt.gpu.depthTexture = depthOf(64, 64)
  const remade = waterTargetsOf(rt, device)
  assert.notEqual(remade, first, 'remade')
  assert.equal(remade.waterDepth.width, 64)
  assert.equal(remade.waterDepth.height, 64)
})
