// A surface's reflection grids and the closures' sides declare the bytes the device made for them —
// the textures, lists and empty marks, the kept hits and hit lighting —, so a retire of them whole
// (`retire` of the grids, `retireDisposable` of the sides, at a release or a resize) gives the
// ledger back exactly what it counts, where a wrapper of no bytes gave it none back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { createClosureSides, layersOf } from './closureSides.ts'
import { createReflectionGrids } from './grids.ts'
import { REFLECTION_TARGET_LAYERS } from './weight.ts'

test("a surface's grids declare the bytes made for them, their kept hits and hit lighting too", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device)
  const grids = createReflectionGrids(device, 'test', [64, 32], true)
  assert.equal(grids.retiredBytes, ledger.bytes, 'as made')
  grids.hits(4, [16, 8])
  grids.lit([16, 8], 2)
  assert.equal(grids.retiredBytes, ledger.bytes, 'with what it keeps for the traces')
})

test("the closures' sides declare the bytes made for them, their grids too", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const target = device.createTexture({
    size: [64, 32, layersOf(REFLECTION_TARGET_LAYERS, 3)],
    format: HDR_FORMAT,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
  })
  const ledger = installGpuDeviceLedger(device)
  const sides = createClosureSides(device, 64, 32, 3, target, REFLECTION_TARGET_LAYERS)
  assert.equal(sides.bytes, ledger.bytes, 'as made')
  for (const side of sides.sides) void side.grids
  assert.equal(sides.bytes, ledger.bytes, 'their grids made at the first read')
})
