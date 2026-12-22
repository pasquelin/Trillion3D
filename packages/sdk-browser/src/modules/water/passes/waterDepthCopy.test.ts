// The scene's depth goes into the water's, and back, whole: a view drawn below the size its targets are made at covers a
// part of them, and a device refuses the copy of a part of a depth texture, the GPU lost with the commands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { DEPTH_FORMAT } from '../../../scene/targetFormats.ts'
import type { WaterFrame } from './waterFrame.ts'
import { encodeShadedTiles, handOverDepth } from './waterPassPhases.ts'

test('the depth is copied whole into the water and back, the view covering a part of it', () => {
  const { device } = fakeDevice()
  const depth = () =>
    device.createTexture({
      size: [64, 48],
      format: DEPTH_FORMAT,
      usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
    })
  const encoder = device.createCommandEncoder(),
    copies: unknown[][] = [],
    copy = encoder.copyTextureToTexture.bind(encoder)
  encoder.copyTextureToTexture = (from, to, size) => {
    copies.push([from.texture, to.texture, size])
    copy(from, to, size)
  }
  const depthTexture = depth(),
    waterDepth = depth()
  const frame = {
    ...{ encoder, depthTexture, targets: { waterDepth }, width: 64, height: 43, listed: false },
    settings: { thinWaterOptimizedClear: true },
  }
  encodeShadedTiles({ ...frame, prepass: false } as unknown as WaterFrame)
  handOverDepth({ ...frame, prepass: true } as unknown as WaterFrame)
  const whole = [64, 48]
  assert.deepEqual(
    copies.map(([, , size]) => size),
    [whole, whole],
  )
  assert.ok(copies[0]![0] === depthTexture && copies[0]![1] === waterDepth, 'into the water')
  assert.ok(copies[1]![0] === waterDepth && copies[1]![1] === depthTexture, 'and back')
})
