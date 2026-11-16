// What the bounce module's stop gives back of what the lighting keeps for the screen probes (the
// store, `lighting/bounce/screen/store.ts`), beside the probes and their caches the module's own test
// proves on a session (`bounceModule.test.ts`): a session of one view, no device, so what the stop
// retires is destroyed at once (`retireOrDestroy`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createWebgpuBounceState } from '../../frame/backend/state/bounce.ts'
import { createScreenProbeStore } from '../../lighting/bounce/screen/store.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { releaseBounce } from './release.ts'

/** A session of one view and no device, its bounce state asked and holding the screen probes' store. */
function stoppedSession() {
  const gpu = {}
  const main = { gpu }
  const bounce = createWebgpuBounceState(true, {})
  const screen = (bounce.screen = createScreenProbeStore())
  const rt = {
    gpu,
    views: { active: main, main, persistent: [] },
    bounce,
  } as unknown as WebgpuPagesRuntime
  return { rt, bounce, screen }
}

test("the stop gives back the meshes' grid the probes culled the meshes to; the store's close destroys one it holds", () => {
  const { rt, screen } = stoppedSession()
  let destroyed = 0
  const grid = { dispose: () => void destroyed++ }
  screen.meshes.grid.view = grid as never
  assert.equal(releaseBounce(rt), true, 'it held one')
  assert.deepEqual(
    [destroyed, screen.meshes.grid.view],
    [1, undefined],
    'destroyed, the next cull makes one anew',
  )
  assert.equal(releaseBounce(rt), false, 'nothing left to give back')
  screen.meshes.grid.view = grid as never
  screen.dispose()
  assert.equal(destroyed, 2, "the store's close destroys it")
})

// Caught: the probes or the store's grid wrapped in a resource of no bytes, which the ledger counts
// 0 given back until the image's submit (`room` 136 or 176, not 256).
test("the stop retires the probes and the store's grid whole, their bytes given back to the budget at once", () => {
  const { rt, bounce, screen } = stoppedSession()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 256 })
  const made = device.createBuffer({ size: 200, usage: GPUBufferUsage.STORAGE })
  Object.assign(rt.gpu, { device })
  let destroyed = 0
  bounce.probes = { bytes: 120, dispose: () => void destroyed++ } as never
  screen.meshes.grid.view = { bytes: 80, dispose: () => (destroyed++, made.destroy()) } as never
  const image = openEncoder(device, () => device.createCommandEncoder())
  assert.equal(releaseBounce(rt), true)
  assert.deepEqual([ledger.bytes, ledger.room, destroyed], [200, 256, 0], 'live, given back')
  destroyRetired(device, image)
  assert.deepEqual([ledger.bytes, ledger.room, destroyed], [0, 256, 2], 'destroyed once')
})

test('the stop leaves no count of the probes it gave back: the metrics say none until an image casts them again', () => {
  const { rt, screen } = stoppedSession()
  screen.metrics = { probes: 64 } as never
  releaseBounce(rt)
  assert.equal(screen.metrics, undefined)
})

test("the stop forgets a refused rig, tried again at the module's start; the host's word off stays said", () => {
  const { rt, bounce } = stoppedSession()
  bounce.reason = 'bounce unavailable: the device refused the pool'
  releaseBounce(rt)
  assert.equal(bounce.reason, null)
  bounce.reason = 'the bounce is switched off; create the explorer with bounce: true'
  releaseBounce(rt)
  assert.match(bounce.reason ?? '', /switched off/)
})

test('the stop lets the stand-ins go, destroyed, each made anew at its next ask, and what the groups named of the last image', () => {
  const { rt, screen } = stoppedSession()
  const gpu = fakeDevice()
  const vectors = screen.noVectors(gpu.device)
  screen.noPoses(gpu.device)
  screen.noCache(gpu.device, 'r32uint')
  screen.inputs = {} as never
  const standIn = (made: { label?: string }) => !!made.label?.startsWith('Trillion3D empty')
  const made = [...gpu.textures, ...gpu.buffers].filter(standIn).length
  assert.ok(made > 0, 'stand-ins made')
  assert.equal(releaseBounce(rt), true, 'it held some')
  assert.equal(gpu.destroyed.filter(standIn).length, made, 'each destroyed once')
  assert.equal(screen.inputs, undefined)
  assert.notEqual(screen.noVectors(gpu.device), vectors, 'made anew at the next ask')
})

test("the stop gives back each view's translucency volume, the drawn one's and one drawn beside it", () => {
  const { rt } = stoppedSession()
  const destroyed: string[] = []
  // Its textures a part given back whole (`GiResources.dispose`), retired with their bytes.
  const volume = (name: string) => ({
    resources: { bytes: 0, dispose: () => void destroyed.push(name) },
  })
  const beside = { gpu: { translucencyGi: volume('beside') } }
  Object.assign(rt.gpu, { translucencyGi: volume('drawn') })
  rt.views.persistent.push(beside as never)
  assert.equal(releaseBounce(rt), true, 'it held some')
  assert.deepEqual(destroyed, ['drawn', 'beside'], 'each destroyed once')
  assert.deepEqual([rt.gpu.translucencyGi, beside.gpu.translucencyGi], [undefined, undefined])
})

test("the stop keeps the meshes' grid a reflections' meshes' stage culls through, the store's still; gives it back once none does", () => {
  const { rt, screen } = stoppedSession()
  let destroyed = 0
  const view = { dispose: () => void destroyed++ }
  screen.meshes.grid.view = view as never
  // The drawn view's reflections cull the meshes through the store's grid (`reflectionMeshesOf`).
  const reflection = { traced: { meshes: { grid: screen.meshes.grid } } }
  Object.assign(rt.gpu, { reflection })
  releaseBounce(rt)
  assert.deepEqual([destroyed, screen.meshes.grid.view], [0, view], 'kept, the one grid')
  assert.equal(
    reflection.traced.meshes.grid,
    screen.meshes.grid,
    'the reflections cull through it still',
  )
  // Their stage made anew, none culls through it: the next stop gives it back.
  reflection.traced.meshes.grid = { view: undefined } as never
  releaseBounce(rt)
  assert.deepEqual([destroyed, screen.meshes.grid.view], [1, undefined], 'given back once')
})
