// The translucent bounce trace's group over the global field (`traceGroupOf`): made again when the field makes its resources again
// (`GlobalFieldRead.readGeneration`), so no image names a page atlas the retire list destroyed once the image that named it was
// submitted (`frameRetire.ts`). Held by the field alone, the group went on naming the old atlas wherever the hit's stand-ins moved
// nothing — no surface atlas read yet, a site's first view —: the next image was submitted over a destroyed buffer, the device lost
// (#1599).
// Mutant: `i.reads.field.readGeneration` dropped from the group's identity, red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { commitSubmitted, destroyRetired, retire } from '../../../gpu/core/frameRetire.ts'
import { opened } from '../../../gpu/core/frameRetire.fixture.ts'
import type { GlobalFieldRead } from '../../../lighting/distanceField/view.ts'
import type { SurfaceHitResources } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { TranslucentBounceState } from './gpu.ts'
import type { TranslucentBounceKernels } from './kernels.ts'
import { traceGroupOf, type GiTraceInputs } from './traceGroup.ts'

/** A global field whose page atlas is the buffer `made` gives, made again with a new generation as the field makes its resources
 *  again (`remake`, `globalField.ts` `ensure`): the old atlas handed back, for the caller to retire as the field does. */
function fieldOf(made: (label: string) => GPUBuffer) {
  let generation = 1
  let atlas = made(`page atlas ${generation}`)
  const read: GlobalFieldRead = {
    readEntries: (first) => [{ binding: first + 2, resource: { buffer: atlas } }],
    get readGeneration() {
      return generation
    },
  }
  return {
    read,
    get atlas() {
      return atlas
    },
    remake() {
      const old = atlas
      atlas = made(`page atlas ${++generation}`)
      return old
    },
  }
}

/** Whether `group`, as the stub device keeps it (its descriptor), names `buffer`. */
const names = (group: GPUBindGroup, buffer: GPUBuffer) =>
  [...(group as unknown as GPUBindGroupDescriptor).entries].some(
    ({ resource }) => (resource as GPUBufferBinding).buffer === buffer,
  )

test('the trace’s group follows the field’s resources made again: no image names the page atlas the retire list destroyed', () => {
  const destroyed: string[] = []
  const made = (label: string) =>
    ({ label, destroy: () => void destroyed.push(label) }) as unknown as GPUBuffer
  const device = {
    createBindGroup: (descriptor: GPUBindGroupDescriptor) => descriptor,
  } as unknown as GPUDevice
  const field = fieldOf(made)
  // The hit's stand-ins, the same every image: no surface atlas read yet.
  const hit = {
    ...{ tables: made('tables'), depth: {}, final: {} },
    ...{ feedback: made('feedback'), grid: made('grid'), instances: made('instances') },
  } as unknown as SurfaceHitResources
  const view = {} as GPUTextureView
  const inputs: GiTraceInputs = {
    ...{ params: made('params'), bounceGrid: made('grid uniform'), lights: made('lights') },
    ...{ probes: view, blue: view, cacheFinal: view, cacheRaw: view, cacheSky: view },
    reads: { field: field.read, hit },
  }
  const state = {
    trace: createWebgpuBindIdentity(1),
    resources: { frame: made('frame'), cones: [view] },
  } as unknown as TranslucentBounceState
  const kernels = { trace: { layout: {} } } as unknown as TranslucentBounceKernels
  // An image: its group names the field's atlas; the field makes its resources again within it.
  const first = opened(device)
  const before = traceGroupOf(device, state, kernels, inputs)
  assert.equal(names(before, field.atlas), true)
  const old = field.remake()
  retire(device, old)
  assert.deepEqual(destroyed, [], 'held while the image that names it is open')
  commitSubmitted(first)
  destroyRetired(device, first)
  assert.deepEqual(destroyed, ['page atlas 1'], 'destroyed once that image was submitted')
  // The next image's group names the atlas made again, never the destroyed one.
  const next = opened(device)
  const after = traceGroupOf(device, state, kernels, inputs)
  assert.equal(names(after, old), false, 'no destroyed buffer in the next image')
  assert.equal(names(after, field.atlas), true)
  assert.equal(traceGroupOf(device, state, kernels, inputs), after, 'made once, then held')
  commitSubmitted(next)
  destroyRetired(device, next)
  assert.deepEqual(destroyed, ['page atlas 1'], 'destroyed once')
})
