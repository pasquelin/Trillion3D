// What the suns' mesh lists give back leaves the state whole: once they are released
// (`releaseMeshShadow`), once the budget refuses a new view (`ensureDfshView`) or a new store
// (`ensureStore`, past the device's largest binding or refused by the budget), nothing the state
// holds reaches the view or the store given back — their records and buffers, once the retired are
// destroyed as a submit destroys them —, nor, released, the mesh scene their groups named. Red where
// the release left the lists group's slots naming the store's buffers and the scene, where a
// refused view left the passes' groups naming the view given back, or a refused store left the
// lists group naming it. The shadow pass's program (`fieldShadowMeshKernel`) is its device's and
// outlives the lists: the bind group it reads them through and the copy of what it names are the
// lists' (`listsBindGroup`), let go with them — red where the program held them in a slot of its
// own, the store and the scene kept as long as the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { destroyRetired, retireBacklog } from '../../../gpu/core/frameRetire.ts'
import type { MeshFieldScene } from '../../distanceField/meshFieldScene.ts'
import { dfshLightGroups } from '../../distanceField/shadow/groups.ts'
import type { DfshPrograms } from '../../distanceField/shadow/pipelines.ts'
import { ensureDfshView, type DfshShape } from '../../distanceField/shadow/view.ts'
import { fieldShadowMeshKernel } from './kernels.ts'
import { createMeshShadowState, releaseMeshShadow, type MeshShadowState } from './meshShadow.ts'
import { ensureStore, listsBindGroup, meshShadowGroup } from './meshShadowStore.ts'

installGpuGlobals()

/** What a test sets of its device: the largest binding it grants, and the limit of its budget,
 *  read at each ask (none: unbounded). */
interface Bounds {
  binding: number
  budget: number | undefined
}

/** A device that keeps nothing of what it makes, so that what the state lets go of is collected,
 *  bounded by `bounds`; its programs compile at once. */
function bareDevice(bounds: Bounds) {
  const destroy = () => {}
  const device = {
    limits: {
      get maxStorageBufferBindingSize() {
        return bounds.binding
      },
      maxBufferSize: 1 << 28,
    },
    createBuffer: (descriptor: GPUBufferDescriptor) => ({ ...descriptor, destroy }),
    createTexture: (descriptor: GPUTextureDescriptor) => ({
      ...descriptor,
      destroy,
      createView: () => ({}),
    }),
    createBindGroup: (descriptor: GPUBindGroupDescriptor) => ({ ...descriptor }),
    createBindGroupLayout: (descriptor: GPUBindGroupLayoutDescriptor) => ({ ...descriptor }),
    createPipelineLayout: (descriptor: GPUPipelineLayoutDescriptor) => ({ ...descriptor }),
    createShaderModule: (descriptor: GPUShaderModuleDescriptor) => ({ ...descriptor }),
    createComputePipelineAsync: async () => ({}),
  } as unknown as GPUDevice
  installGpuDeviceLedger(device, { limit: () => bounds.budget })
  return device
}

/** Bounds that admit every list of these tests. */
const unbounded = (): Bounds => ({ binding: 1 << 27, budget: undefined })

const programs = { layouts: { cull: {}, offsets: {}, scatter: {} } } as unknown as DfshPrograms
const SHAPE: DfshShape = { objects: 256, tiles: 4, perTile: 8 }
const WIDER: DfshShape = { objects: 256, tiles: 8, perTile: 8 }

/** A mesh scene, its fields' entries its own buffers. */
const scene = () => {
  const fields = [{}, {}, {}]
  return {
    generation: 1,
    count: 1,
    bindEntries: (first: number) =>
      fields.map((buffer, k) => ({ binding: first + k, resource: { buffer } })),
  } as unknown as MeshFieldScene
}

/** An image's lists made on `device` as `encodeMeshShadow` makes them — the view, the passes'
 *  groups over it and the mesh scene, the store and the lists group over it —, and weak references
 *  to each. */
function listed(state: MeshShadowState, device: GPUDevice) {
  const objects = scene()
  const view = ensureDfshView(state.dfsh, device, SHAPE)
  assert.ok(view, 'the view is made')
  dfshLightGroups(state.dfsh, device, programs, view, objects)
  const store = ensureStore(state, device, view.shape.tiles, SHAPE.perTile * 16)
  assert.ok(store, 'the store is made')
  meshShadowGroup(state.group, store, objects)
  return {
    view: [new WeakRef(view), new WeakRef(view.params), new WeakRef(view.tileData)],
    store: [new WeakRef(store), new WeakRef(store.params), new WeakRef(store.lists)],
    scene: new WeakRef(objects),
  }
}

/** Whether every one of `refs` was collected. */
const goneAll = (refs: readonly WeakRef<object>[]) => refs.every((ref) => !ref.deref())

test('released, the lists reach neither their view, nor their store, nor the mesh scene', async () => {
  const state = createMeshShadowState()
  const refs = (() => {
    const device = bareDevice(unbounded())
    const made = listed(state, device)
    releaseMeshShadow(state)
    destroyRetired(device)
    return made
  })()
  assert.ok(await collectUntil(() => goneAll(refs.view)), 'the view is let go')
  assert.ok(await collectUntil(() => goneAll(refs.store)), 'the store and its buffers are let go')
  assert.ok(await collectUntil(() => !refs.scene.deref()), 'the mesh scene is let go')
})

// Fails where a release after the device was replaced retires the lists' buffers on the old device:
// its retire list is never walked again, so they are never destroyed and its ledger keeps them.
test('released once the device was replaced, the lists go at once: nothing waits on the old device', () => {
  const device = bareDevice(unbounded())
  const state = createMeshShadowState()
  listed(state, device)
  releaseMeshShadow(state, true)
  assert.equal(retireBacklog(device).retired, 0, 'nothing retired on the old device')
  assert.equal(state.dfsh.view, undefined)
  assert.equal(state.store, undefined)
})

test('released, the lists reach neither their store nor the mesh scene through the shadow pass’s program, which lives on', async () => {
  const device = bareDevice(unbounded())
  const kernel = fieldShadowMeshKernel(device, 'grey')
  const state = createMeshShadowState()
  const refs = (() => {
    const made = listed(state, device)
    const group = listsBindGroup(kernel, state.group)
    assert.equal(
      listsBindGroup(kernel, state.group),
      group,
      'the group is kept while the lists stand',
    )
    releaseMeshShadow(state)
    destroyRetired(device)
    return made
  })()
  assert.ok(await collectUntil(() => goneAll(refs.store)), 'the store and its buffers are let go')
  assert.ok(await collectUntil(() => !refs.scene.deref()), 'the mesh scene is let go')
  assert.equal(fieldShadowMeshKernel(device, 'grey'), kernel, 'the program lives on')
})

test('a wider view the budget refuses: the passes’ groups no longer name the view given back', async () => {
  const state = createMeshShadowState()
  const refs = (() => {
    const bounds = unbounded()
    const device = bareDevice(bounds)
    const made = listed(state, device)
    bounds.budget = 0
    assert.equal(ensureDfshView(state.dfsh, device, WIDER), undefined, 'refused')
    destroyRetired(device)
    return made
  })()
  assert.ok(state.dfsh.why, 'the refusal is said')
  assert.equal(state.dfsh.groups.groups, undefined, 'no group over a view')
  assert.ok(await collectUntil(() => goneAll(refs.view)), 'the view given back is let go')
})

for (const [refusal, bound] of [
  ['past the largest binding of the device', (bounds: Bounds) => (bounds.binding = 64)],
  ['the budget refuses', (bounds: Bounds) => (bounds.budget = 0)],
] as const)
  test(`a store ${refusal}: the lists group no longer names the store given back`, async () => {
    const state = createMeshShadowState()
    const refs = (() => {
      const bounds = unbounded()
      const device = bareDevice(bounds)
      const made = listed(state, device)
      bound(bounds)
      assert.equal(ensureStore(state, device, 8, SHAPE.perTile * 64), undefined, 'refused')
      destroyRetired(device)
      return made
    })()
    assert.ok(state.dfsh.why, 'the refusal is said')
    assert.equal(state.group.store, undefined, 'the group names no store')
    assert.ok(await collectUntil(() => goneAll(refs.store)), 'the store given back is let go')
  })
