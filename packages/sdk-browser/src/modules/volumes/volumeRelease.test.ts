// A view's density volumes let go (`releaseViewVolumes`) retire each buffer and texture it
// held — and, with the scene's last view, the scene's stand-ins and frames uploaded — one at a
// time on its device: the budget counts their bytes given back at once, though they stand until
// the image that may name them settled. The module's stop retires the scene's GPU part though a
// capture the walk of the views does not reach holds it (`releaseSessionVolumes`), and a scene's
// part idle past its delay is dropped with the session's read of the file (`dropIdleScene`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { IDLE_KEEP_IMAGES } from '../../gpu/core/idleKeep.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import {
  dropIdleScene,
  releaseSessionVolumes,
  releaseViewVolumes,
  sceneOf,
  states,
  type State,
} from './liveShadingState.ts'
import { FOLLOWS_ONE } from './session.fixture.ts'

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

/** A session of the kit's device drawing its main view alone, its file read by a reader that
 *  counts the reads it lets go (`SparseVolumesReader.forget`). */
function sessionOf() {
  const { device } = fakeDevice()
  let forgets = 0
  const reader = Object.assign(() => new Promise<never>(() => {}), {
    forget: () => void forgets++,
    ...FOLLOWS_ONE,
  })
  const main = { gpu: {} }
  const rt = {
    gpu: main.gpu,
    views: { main, active: main, persistent: [] },
    run: { frame: 0 },
    context: { sparseVolumesFile: reader },
  } as unknown as WebgpuPagesRuntime
  return { device, rt, forgets: () => forgets }
}

test("the module's stop retires the scene's GPU part though a capture aside still holds it", () => {
  const { device, rt } = sessionOf()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1_000_000 })
  const scene = sceneOf(rt, device)
  // A capture drawn aside, neither the drawn view nor a kept one: the walk of the views misses it.
  scene.holders.add(viewKey({}))
  const texture = () =>
    device.createTexture({
      size: { width: 4, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
  scene.stand = texture()
  scene.uploads.set('a:0', {
    gpu: { pageTable: texture(), tiles: [texture()] },
  } as never)
  assert.ok(ledger.bytes > 0)
  const image = openEncoder(device, () => device.createCommandEncoder())
  assert.equal(releaseSessionVolumes(rt), true)
  assert.deepEqual([scene.uploads.size, scene.stand], [0, undefined], "the scene's part let go")
  destroyRetired(device, image)
  assert.equal(ledger.bytes, 0, 'every texture given back')
})

test("a scene's part idle past its delay is dropped with the session's read of its file", () => {
  const { device, rt, forgets } = sessionOf()
  const scene = sceneOf(rt, device)
  scene.idleSince = 0
  dropIdleScene(rt)
  assert.deepEqual([scene.closed, forgets()], [false, 0], 'within its delay: kept')
  ;(rt.run as { frame: number }).frame = IDLE_KEEP_IMAGES
  dropIdleScene(rt)
  assert.deepEqual([scene.closed, forgets()], [true, 1], 'dropped, its file let go')
  assert.notEqual(sceneOf(rt, device), scene, 'the next ask makes another')
})
