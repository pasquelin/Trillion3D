import { heldGroup } from '../../../gpu/bind/bindIdentity.ts'
import { namedEntries, wholeBuffer } from '../../../gpu/core/computeBindings.ts'
import { ledgerAdmitted, type HeldAllocation } from '../../../gpu/core/deviceLedger.ts'
import {
  DFSH_BINDING as B,
  DFSH_MAX_LIGHTS,
  DFSH_PARAMS_BYTES,
} from '../../distanceField/shadow/layout.ts'
import type { MeshFieldScene } from '../../distanceField/meshFieldScene.ts'
import { viewResources } from '../../distanceField/viewResources.ts'
import type { Kernel } from '../kernel.ts'
import type { MeshShadow, MeshShadowState } from './meshShadow.ts'
import { MESH_SHADOW_GROUP } from './meshShadowWgsl.ts'

/**
 * WHERE THE IMPRINTS' MESH LISTS LIE (`meshShadow.ts` makes them): the buffers the shadow pass reads — a uniform block a sun and the suns'
 * tile lists in one buffer —, made where the device and its budget admit them, and the group the pass reads them through.
 */

/** Where `listRegions` says the arrays begin, written again at each call: its caller reads it at once. */
const regions = { offsets: 0, counts: 0, data: 0, words: 0 }

/** Where the three arrays of the suns' lists begin in the one buffer that holds them, in words: the tiles' start offsets, their counts, then the entries (`tiles` words of each of the first two and `entries` of the third, a sun). */
export function listRegions(tiles: number, entries: number) {
  regions.counts = tiles * DFSH_MAX_LIGHTS
  regions.data = 2 * tiles * DFSH_MAX_LIGHTS
  regions.words = (2 * tiles + entries) * DFSH_MAX_LIGHTS
  return regions
}

/** The buffers the shadow pass reads: a uniform block a sun, and the suns' tile lists one after the other in one buffer (`listRegions`), which keeps the pass within the storage buffers a stage is granted. */
export interface ListStore extends HeldAllocation {
  readonly params: GPUBuffer
  readonly lists: GPUBuffer
  readonly tiles: number
  readonly entries: number
  /** Retires its buffers, at once where the device was `replaced`. */
  dispose(replaced?: boolean): void
}

/** The store of `side` × `side` tiles and `entries` list entries a sun, the `held` one if it is that, else made (the old one given back), or none where the budget refuses it. */
export function ensureStore(
  state: MeshShadowState,
  device: GPUDevice,
  side: number,
  entries: number,
) {
  const held = state.store
  if (held && held.tiles === side * side && held.entries === entries) return held
  return makeStore(state, device, side * side, entries)
}

/** The store of `tiles` tiles and `entries` list entries a sun made where the device and its budget admit it (`ensureStore`). A
 *  function of its own: the closure that makes the store reads the sizes, which would put them in a context `ensureStore` made at
 *  every call, the held store's too. */
function makeStore(state: MeshShadowState, device: GPUDevice, tiles: number, entries: number) {
  const held = state.store
  const sizes = {
    params: DFSH_PARAMS_BYTES * DFSH_MAX_LIGHTS,
    lists: listRegions(tiles, entries).words * 4,
  }
  // The lists are one binding: where it passes what the device grants a buffer, the suns are lit through the global field.
  const { maxStorageBufferBindingSize, maxBufferSize } = device.limits
  if (sizes.lists > Math.min(maxStorageBufferBindingSize, maxBufferSize)) {
    held?.dispose()
    state.store = undefined
    releaseListsGroup(state.group)
    state.dfsh.why = 'the suns’ meshes lists pass the largest buffer binding of the device'
    return undefined
  }
  const { value, why } = ledgerAdmitted(device, {
    held,
    asked: Object.values(sizes).reduce((sum, bytes) => sum + bytes, 0),
    what: 'the suns’ meshes lists on the imprints',
    make: () => {
      const { buffer, dispose } = viewResources(device, 'Trillion3D imprints sun meshes')
      const STORAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      return {
        params: buffer('params', sizes.params, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
        lists: buffer('lists', sizes.lists, STORAGE),
        tiles,
        entries,
        bytes: Object.values(sizes).reduce((sum, bytes) => sum + bytes, 0),
        dispose,
      }
    },
  })
  state.store = value
  // Refused, the held store was given back: the group over it lets go of its buffers and of the scene.
  if (!value) releaseListsGroup(state.group)
  state.dfsh.why = why
  return value
}

export type SunStore = NonNullable<ReturnType<typeof makeStore>>

/** The group the shadow pass reads the suns' lists through, held by the state: the store's buffers and the meshes', written in
 *  place at each image (`meshShadowGroup`) — the pass's kernel copies what `identity` names to know a moved one (`Kernel.group`):
 *  the store's two buffers, the mesh scene and its generation (a count the scene keeps, which a new scene starts again) —, and
 *  the bind group over them with that copy (`held`), which the state lets go with them. */
export interface MeshListsGroup extends MeshShadow {
  readonly identity: unknown[]
  store: SunStore | undefined
  objects: MeshFieldScene | undefined
}

/** A group naming nothing yet, its entries read from what it names when the kernel makes it. */
export function meshListsGroup(): MeshListsGroup {
  const named = (resources: Partial<Record<keyof typeof B, GPUBindingResource>>) =>
    namedEntries(B, resources)
  const group: MeshListsGroup = {
    identity: [undefined, undefined, undefined, 0],
    held: heldGroup(),
    store: undefined,
    objects: undefined,
    entries: () => [
      ...named({
        params: wholeBuffer(group.store!.params),
        tileOffsets: wholeBuffer(group.store!.lists),
      }),
      ...group.objects!.bindEntries(B.objects),
    ],
  }
  return group
}

/** `group` naming nothing, as `meshListsGroup` made it: the store it named — given back, or refused — and the mesh scene let go, by
 *  its slots too, and by the bind group over them and the copy the kernel compared (`held`). */
export function releaseListsGroup(group: MeshListsGroup) {
  group.store = undefined
  group.objects = undefined
  group.identity[0] = group.identity[1] = group.identity[2] = undefined
  group.identity[3] = 0
  group.held.identity.clear()
  group.held.group = undefined
}

/** The bind group the shadow pass reads `lists` through, on `kernel`'s group `MESH_SHADOW_GROUP`, held by the lists (`MeshShadow.held`):
 *  the kernel lives as long as its device, and a group it held would keep the store and the mesh scene past the lists' release. */
export const listsBindGroup = (kernel: Pick<Kernel<string>, 'group'>, lists: MeshShadow) =>
  kernel.group(lists.identity, lists.entries, MESH_SHADOW_GROUP, lists.held)

/** `group` naming the store's buffers and the meshes' fields of this image. */
export function meshShadowGroup(
  group: MeshListsGroup,
  store: SunStore,
  objects: MeshFieldScene,
): MeshShadow {
  group.store = store
  group.objects = objects
  group.identity[0] = store.params
  group.identity[1] = store.lists
  group.identity[2] = objects
  group.identity[3] = objects.generation
  return group
}
