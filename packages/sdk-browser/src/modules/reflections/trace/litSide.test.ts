// The hit lighting's view of a closure past the first (`litSideOf`) follows the side's grids: the
// traced reflections module's stop gives them back (`ClosureSide.releaseGrids`) and the start makes
// them again, the hit lighting then lighting the new grids, never the retired ones.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { createClosureSides } from '../../../lighting/reflections/closureSides.ts'
import { litSideOf } from './traceEncode.ts'

installGpuGlobals()

test("a closure side's hit lighting lights the grids made after a stop and a start, never the retired ones", () => {
  const { device } = fakeDevice()
  const target = device.createTexture({
    size: [8, 4, 4],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const [side] = createClosureSides(device, 8, 4, 2, target, 2).sides
  const inputs = { closureNormals: [{} as GPUTextureView] }
  const before = litSideOf(side!, inputs)
  assert.equal(before.grids, side!.grids)
  assert.equal(litSideOf(side!, inputs), before, 'kept while the grids stay')
  side!.releaseGrids(() => {})
  const after = litSideOf(side!, inputs)
  assert.notEqual(after.grids, before.grids, 'the retired grids no longer lit')
  assert.equal(after.grids, side!.grids, 'the grids made again')
})
