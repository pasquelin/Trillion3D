// A view's heterogeneous volumes let go (`releaseViewVolumes`) retire each buffer and texture it
// held — and, with the scene's last view, the scene's stand-ins and frames uploaded — one at a
// time on its device: the budget counts their bytes given back at once, though they stand until
// the image that may name them settled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { releaseViewVolumes, states, type State } from './liveShadingState.ts'

installGpuGlobals()

test("a view's volumes let go give their bytes back to the budget at once, destroyed once the image that may name them settled", () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1_000_000 })
  const texture = (label: string) =>
    device.createTexture({
      label,
      size: { width: 4, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
  const gpu = {}
  const key = viewKey(gpu)
  const scene = {
    device,
    owner: { run: { frame: 0 } },
    holders: new Set([key]),
    uploads: new Map([
      ['a:0', { gpu: { pageTable: texture('page table'), tiles: [texture('atlas'), undefined] } }],
    ]),
    stand: texture('stand-in'),
    standBeerOut: new Map([['rgba16float', texture('beer out')]]),
  }
  states.set(key, {
    device,
    scene,
    buffers: new Map([['grid', device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE })]]),
    steps: new Map([['beer', texture('step')]]),
    caches: new Map([['cache', texture('cache')]]),
    maps: [],
    animated: 0,
  } as unknown as State)
  const live = ledger.bytes
  assert.ok(live > 256, 'the view and the scene counted live')
  const image = openEncoder(device, () => device.createCommandEncoder())
  assert.equal(releaseViewVolumes(gpu), true)
  assert.deepEqual([ledger.bytes, ledger.room], [live, 1_000_000], 'live, their bytes given back')
  destroyRetired(device, image)
  assert.deepEqual([ledger.bytes, ledger.room], [0, 1_000_000], 'given back once')
  assert.deepEqual([scene.uploads.size, scene.stand], [0, undefined], "the scene's part let go")
})
