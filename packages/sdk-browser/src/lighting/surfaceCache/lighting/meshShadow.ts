import { namedEntries, wholeBuffer } from '../../../gpu/core/computeBindings.ts'
import type { SurfaceCacheSettings } from '../../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import { CENTIMETRES_PER_METRE as CM } from '../../../../../sdk-core/src/page/format.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { vsmMapSettings } from '../../shadows/vsm/frame/vsmFarShadow.ts'
import type { VsmLightAllocation } from '../../shadows/vsm/frameSetup.ts'
import { ledgerAdmitted, type HeldAllocation } from '../../../gpu/core/deviceLedger.ts'
import { objectCapacity } from '../../rays/meshTrace/gridPasses.ts'
import {
  boxBounds,
  createVolumeBounds,
  type VolumeBounds,
} from '../../distanceField/shadow/bounds.ts'
import {
  createDfshState,
  encodeShadowTiles,
  type DfshState,
  type SunList,
} from '../../distanceField/shadow/frame.ts'
import { dfshLightGroups } from '../../distanceField/shadow/groups.ts'
import {
  DFSH_BINDING as B,
  DFSH_MAX_LIGHTS,
  DFSH_PARAMS,
  DFSH_PARAMS_BYTES,
  DFSH_PARAMS_STRIDE,
} from '../../distanceField/shadow/layout.ts'
import {
  snapTexelsOf,
  tilesOf,
  writeDfshParams,
  type DfshSettings,
} from '../../distanceField/shadow/params.ts'
import { dfshPrograms, dfshProgramsReady } from '../../distanceField/shadow/pipelines.ts'
import { ensureDfshView, type DfshShape } from '../../distanceField/shadow/view.ts'
import { viewResources } from '../../distanceField/viewResources.ts'
import type { MeshFieldScene } from '../../distanceField/meshFieldScene.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/**
 * THE MESHES' FIELDS THE SUNS' SHADOW ON THE CARDS IS TRACED THROUGH (`fieldShadowMesh`, `fieldShadowWgsl.ts`), listed before the lighting.
 * For each sun with shadows (the first `DFSH_MAX_LIGHTS`, one pass of lists a directional light as the reference makes), the meshes that
 * cast one are culled to the volume the cards are kept in — a cube round the eye, as far as the cards reach — and the sun, and listed by tile
 * of the volume's shadow space across it (`encodeShadowTiles`, over a shadow space of the volume's bounds), the settings of its tiles
 * the view's (`dfshSettingsOf`), every mesh listed, the ones made of clusters too: the sun's shadow maps draw the clusters at any distance
 * but do not reach the cards, so this is the only distance-field shadow of a sun. The passes make one sun's lists after the other in the
 * view's buffers, each copied after its pass to
 * the place of its sun in the buffers the shadow pass reads (`ListStore`). Every other light is traced through the global field. None
 * where the option is off, the scene has no mesh with a field, no sun casts a shadow, the programs are not compiled or the memory is
 * refused (`state.dfsh.why`): the image is then lit through the global field.
 */

/** What the shadow pass through the suns' meshes reads of the lists, in its bind group `MESH_SHADOW_GROUP`: the resources it names (to know a moved one)
 *  and the entries of the group. */
export interface MeshShadow {
  /** The group of the pass that traces the suns through the lists and the meshes' fields (`fieldShadowMeshKernel`). */
  readonly identity: readonly unknown[]
  entries(): GPUBindGroupEntry[]
}

/** Where `listRegions` says the arrays begin, written again at each call: its caller reads it at once. */
const regions = { offsets: 0, counts: 0, data: 0, words: 0 }

/** Where the three arrays of the suns' lists begin in the one buffer that holds them, in words: the tiles' start offsets, their counts, then the entries (`tiles` words of each of the first two and `entries` of the third, a sun). */
function listRegions(tiles: number, entries: number) {
  regions.counts = tiles * DFSH_MAX_LIGHTS
  regions.data = 2 * tiles * DFSH_MAX_LIGHTS
  regions.words = (2 * tiles + entries) * DFSH_MAX_LIGHTS
  return regions
}

/** The buffers the shadow pass reads: a uniform block a sun, and the suns' tile lists one after the other in one buffer (`listRegions`), which keeps the pass within the storage buffers a stage is granted. */
interface ListStore extends HeldAllocation {
  readonly params: GPUBuffer
  readonly lists: GPUBuffer
  readonly tiles: number
  readonly entries: number
}

/** A sun of the cards' volume, its record written in place at each image (`listSuns`), its bounds made again only once its direction
 *  or the volume's `reach` moved. */
type HeldSun = { toLight: [number, number, number]; bounds: VolumeBounds; reach: number }

/** What the host holds of the suns' lists between images: what an image writes in place, so that it makes nothing. */
export interface MeshShadowState {
  /** The lists' passes' resources, one sun's lists at a time. */
  readonly dfsh: DfshState
  store: ListStore | undefined
  /** The suns of the cards' volume (`listSuns`), `DFSH_MAX_LIGHTS` records, and the tiles along each listed sun's grid. */
  readonly suns: readonly HeldSun[]
  readonly sides: number[]
  /** The shape of the view the image asks (`ensureDfshView`). */
  readonly shape: DfshShape
  /** The group the shadow pass reads the lists through (`meshShadowGroup`). */
  readonly group: HeldGroup
}

export const createMeshShadowState = (): MeshShadowState => ({
  dfsh: createDfshState(),
  store: undefined,
  suns: Array.from({ length: DFSH_MAX_LIGHTS }, () => ({
    toLight: [0, 0, 0],
    bounds: createVolumeBounds(),
    reach: -1,
  })),
  sides: new Array<number>(DFSH_MAX_LIGHTS).fill(0),
  shape: { objects: 0, tiles: 0, perTile: 0 },
  group: heldGroup(),
})

/** Gives the memory of the lists back: the state holds none after, nor groups over it. */
export function releaseMeshShadow(state: MeshShadowState) {
  state.dfsh.view?.dispose()
  state.dfsh.view = undefined
  state.dfsh.groups = undefined
  state.store?.dispose()
  state.store = undefined
  state.group.store = undefined
  state.group.objects = undefined
}

/** The least squared length of a sun's direction that points somewhere. */
const SUN_DIRECTION_SQ = 1e-12

/** The sun of a map of the frame where it casts a shadow from a direction, else none. Its squared length worked and compared here,
 *  in `lengthSqVector3`'s order: the shared helper's reads are any caller's, and a double it reads or returns is boxed where the
 *  optimiser leaves the call in place — the comparison hands on a boolean alone. */
const castingSun = (projected: VsmLightAllocation) => {
  const sun = projected.clipmap?.light
  if (!sun?.shadow) return undefined
  const d = sun.direction
  return d[0] * d[0] + d[1] * d[1] + d[2] * d[2] >= SUN_DIRECTION_SQ ? sun : undefined
}

/** The centre of the cards' volume, from the eye. */
const EYE_CENTRE = [0, 0, 0] as const

/** The unit direction toward a sun, worked before it is compared with the held one (`listSuns`). */
const toward = new Float64Array(3)

/** The unit direction toward the sun of direction `d` into `toward`: `normalizeVector3OrZero`'s bits negated, the direction long
 *  enough (`castingSun`). Worked here, where the reads and the writes see a sun's direction and this scratch alone: in the shared
 *  helper they are any caller's, and each double read or written there is boxed. */
function towardSun(d: ArrayLike<number>) {
  const x = d[0],
    y = d[1],
    z = d[2]
  const sq = x * x + y * y + z * z
  if (sq === 1) {
    toward[0] = -x
    toward[1] = -y
    toward[2] = -z
    return
  }
  const s = 1 / Math.sqrt(sq)
  toward[0] = -(x * s)
  toward[1] = -(y * s)
  toward[2] = -(z * s)
}

/** The frame's suns that cast a shadow, the first `DFSH_MAX_LIGHTS`, written into `suns`: the unit
 *  direction toward each and the bounds of the cube `reach` centimetres round the eye, made again
 *  only once the sun or the reach moved; how many. */
function listSuns(rt: WebgpuPagesRuntime, reach: number, suns: readonly HeldSun[]) {
  const projected = rt.lights.vsm?.plan?.projected
  if (!projected) return 0
  let count = 0
  for (let k = 0; k < projected.length && count < DFSH_MAX_LIGHTS; k++) {
    const sun = castingSun(projected[k])
    if (!sun) continue
    const held = suns[count++]
    towardSun(sun.direction)
    const { toLight } = held
    if (
      held.reach === reach &&
      toLight[0] === toward[0] &&
      toLight[1] === toward[1] &&
      toLight[2] === toward[2]
    )
      continue
    toLight[0] = toward[0]
    toLight[1] = toward[1]
    toLight[2] = toward[2]
    held.reach = reach
    boxBounds(EYE_CENTRE, reach / CM, toLight, held.bounds)
  }
  return count
}

/** Whether a sun of the frame casts a shadow, as `listSuns` would list one: asked at each image, it makes nothing. */
function sunCasts(rt: WebgpuPagesRuntime) {
  const projected = rt.lights.vsm?.plan?.projected
  if (!projected) return false
  for (let k = 0; k < projected.length; k++) if (castingSun(projected[k])) return true
  return false
}

/** A sun the lists are made for: the unit direction toward it and the bounds of the volume its meshes are culled and listed to. */
export interface ListedSun {
  readonly toLight: readonly [number, number, number]
  readonly bounds: VolumeBounds
}

/** Whether the scene has what the lists are made of: a mesh with a field and a sun that casts a shadow. */
export function meshShadowWanted(rt: WebgpuPagesRuntime) {
  const objects = rt.distanceFields?.scene?.meshes
  return !!objects && objects.generation > 0 && objects.count > 0 && sunCasts(rt)
}

const settings = {} as DfshSettings

/** What `settings.snapTexels` was worked from (`dfshSettingsOf`): it is worked again only once either moves. */
const snapFrom = { resolution: -1, limit: -1 }

/** The settings of the lists, `quality` to `snapTexels` (`SUN_SHADOW_RULES`), into `settings`, on a device whose textures go to `limit`
 *  texels across. The snap texels are a whole number of 32 bits (their rule bounds them) held as one, worked only once the resolution or
 *  the device moves: a clamp's value handed back each image was boxed. */
function dfshSettingsOf(rt: WebgpuPagesRuntime, limit: number) {
  const { shadows } = vsmMapSettings(rt)
  settings.quality = shadows.distanceFieldShadowQuality
  settings.tileSize = shadows.distanceFieldShadowTileSize
  settings.twoSidedBias = shadows.distanceFieldShadowTwoSidedBias
  settings.perTile = shadows.distanceFieldShadowObjectsPerTile
  settings.compactTiles = shadows.distanceFieldShadowCompactTiles
  const resolution = shadows.distanceFieldShadowSnapResolution
  if (resolution === snapFrom.resolution && limit === snapFrom.limit) return
  snapFrom.resolution = resolution
  snapFrom.limit = limit
  settings.snapTexels = snapTexelsOf(resolution, limit) | 0
}

const floats = new Float32Array((DFSH_MAX_LIGHTS * DFSH_PARAMS_STRIDE) / 4)
const words = new Uint32Array(floats.buffer)
/** The suns' blocks, side by side, as the shadow pass reads them. */
const blocks = new Float32Array((DFSH_MAX_LIGHTS * DFSH_PARAMS_BYTES) / 4)
const blockWords = new Uint32Array(blocks.buffer)
/** The store of `side` × `side` tiles and `entries` list entries a sun, the `held` one if it is that, else made (the old one given back), or none where the budget refuses it. */
function ensureStore(state: MeshShadowState, device: GPUDevice, side: number, entries: number) {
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
    state.dfsh.why = 'the suns’ meshes lists pass the largest buffer binding of the device'
    return undefined
  }
  const { value, why } = ledgerAdmitted(device, {
    held,
    asked: Object.values(sizes).reduce((sum, bytes) => sum + bytes, 0),
    what: 'the suns’ meshes lists on the cards',
    make: () => {
      const { buffer, dispose } = viewResources(device, 'Trillion3D cards sun meshes')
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
  state.dfsh.why = why
  return value
}

type SunStore = NonNullable<ReturnType<typeof makeStore>>
type SunView = NonNullable<ReturnType<typeof ensureDfshView>>

/** The lists' sizes of an image, a sun's entries and tiles, written again at each image. */
const sizes = { entries: 0, tilesPerSun: 0 }

/** What a sun's parameters are written from (`writeDfshParams`), and the scene they name, written again for each sun. */
const sunInput: Parameters<typeof writeDfshParams>[3] = frameRecord({
  eye: EYE_CENTRE,
  toLight: [0, 0, 0],
  bounds: createVolumeBounds(),
})
const scene = { objects: 0 }

/** The first `count` suns' parameter blocks written into `blocks`: each sun's parameters, its ray bias, and where its lists lie in the store. */
function writeSunBlocks(
  suns: readonly ListedSun[],
  count: number,
  eye: ArrayLike<number>,
  objectCount: number,
  options: Pick<SurfaceCacheSettings, 'surfaceCacheDirectLightingMeshSdfShadowRayBias'>,
) {
  const at = DFSH_PARAMS.at
  const { entries, tilesPerSun } = sizes
  const { offsets, counts, data } = listRegions(tilesPerSun, entries)
  blocks.fill(0)
  sunInput.eye = eye
  scene.objects = objectCount
  for (let sun = 0; sun < count; sun++) {
    sunInput.toLight = suns[sun].toLight
    sunInput.bounds = suns[sun].bounds
    writeDfshParams(floats, words, sun, sunInput, settings, scene)
    const base = (sun * DFSH_PARAMS_STRIDE) / 4
    // The mesh bias of the rays, centimetres, in the fourth word of the range.
    floats[base + at.range + 3] = options.surfaceCacheDirectLightingMeshSdfShadowRayBias
    const own = (sun * DFSH_PARAMS_BYTES) / 4
    for (let k = 0; k < DFSH_PARAMS_BYTES / 4; k++) blocks[own + k] = floats[base + k]
    // Where the sun's lists lie in the store (the lists' passes read none of these words): its first tile in `counts.z`, its first entry in `lists.x`, and
    // where the arrays begin in the buffer: the offsets in `lists.y`, the counts in `lists.z`, the entries in `lists.w`.
    blockWords[own + at.counts + 2] = sun * tilesPerSun
    blockWords[own + at.lists] = sun * entries
    blockWords[own + at.lists + 1] = offsets
    blockWords[own + at.lists + 2] = counts
    blockWords[own + at.lists + 3] = data
  }
}

/** A sun's lists as its passes read them (`encodeShadowTiles`), written again for each sun. */
const sunList: SunList = { side: 0, index: 0, objects: 0, settings }

/** The suns' lists made for the volume's tiles, `state.sides[sun]` tiles a side for each of the first `count`, copied into the store at the place of each sun. */
function encodeSunLists(
  encoder: GPUCommandEncoder,
  state: MeshShadowState,
  device: GPUDevice,
  programs: ReturnType<typeof dfshPrograms>,
  view: SunView,
  store: SunStore,
  objects: MeshFieldScene,
  count: number,
) {
  const { entries, tilesPerSun } = sizes
  const groups = dfshLightGroups(state.dfsh, device, programs, view, objects)
  const { offsets, counts, data } = listRegions(tilesPerSun, entries)
  sunList.objects = objects.count
  for (let sun = 0; sun < count; sun++) {
    const side = state.sides[sun]
    sunList.side = side
    sunList.index = sun
    encodeShadowTiles(encoder, programs, view, groups, sunList)
    const lists = store.lists
    const tiles = side * side
    encoder.copyBufferToBuffer(
      view.tileOffsets,
      0,
      lists,
      (offsets + sun * tilesPerSun) * 4,
      tiles * 4,
    )
    encoder.copyBufferToBuffer(
      view.tileCounts,
      0,
      lists,
      (counts + sun * tilesPerSun) * 4,
      tiles * 4,
    )
    encoder.copyBufferToBuffer(
      view.tileData,
      0,
      lists,
      (data + sun * entries) * 4,
      settings.perTile * tiles * 4,
    )
  }
}

/** The group the shadow pass reads the suns' lists through, held by the state: the store's buffers and the meshes', written in
 *  place at each image (`meshShadowGroup`) — the pass's kernel copies what `identity` names to know a moved one (`Kernel.group`). */
interface HeldGroup extends MeshShadow {
  readonly identity: unknown[]
  store: SunStore | undefined
  objects: MeshFieldScene | undefined
}

/** A group naming nothing yet, its entries read from what it names when the kernel makes it. */
function heldGroup(): HeldGroup {
  const named = (resources: Partial<Record<keyof typeof B, GPUBindingResource>>) =>
    namedEntries(B, resources)
  const group: HeldGroup = {
    identity: [undefined, undefined, 0],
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

/** `group` naming the store's buffers and the meshes' fields of this image. */
function meshShadowGroup(group: HeldGroup, store: SunStore, objects: MeshFieldScene): MeshShadow {
  group.store = store
  group.objects = objects
  group.identity[0] = store.params
  group.identity[1] = store.lists
  group.identity[2] = objects.generation
  return group
}

/** The view's shape the first `count` of `suns` ask, into `state.shape` — the meshes and the grid only grow —, the tiles along each one's
 *  grid into `state.sides`; the entries of the widest. */
function askShape(
  state: MeshShadowState,
  objects: MeshFieldScene,
  suns: readonly ListedSun[],
  count: number,
) {
  let most = 0
  for (let sun = 0; sun < count; sun++) {
    const side = tilesOf(suns[sun].bounds, settings)
    state.sides[sun] = side
    if (side > most) most = side
  }
  const held = state.dfsh.view?.shape
  state.shape.objects = Math.max(held?.objects ?? 0, objectCapacity(objects.count))
  state.shape.tiles = Math.max(held?.tiles ?? 0, most)
  state.shape.perTile = settings.perTile
  return settings.perTile * most * most
}

/**
 * Lists the meshes of `rt`'s scene for the suns on `encoder`, before the lighting's pass, for the cards' volume `reach` centimetres round
 * the eye `eye` (metres), or for the volumes `suns` name (the first `DFSH_MAX_LIGHTS`; the sun's cascade of the view, `classic/fieldShadow/`): the lists and the suns' uniform, as a group for the shadow pass, or none (and why in `state.dfsh`).
 * What an image works with is held by `state` and written in place — once its resources are made, an image allocates nothing.
 */
export function encodeMeshShadow(
  state: MeshShadowState,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  options: Pick<SurfaceCacheSettings, 'surfaceCacheDirectLightingMeshSdfShadowRayBias'>,
  volume: {
    eye: ArrayLike<number>
    reach: number
    suns?: readonly ListedSun[]
    /** How many of `suns` are listed; all of them where it is absent. */
    count?: number
  },
): MeshShadow | undefined {
  const objects: MeshFieldScene | undefined = rt.distanceFields?.scene?.meshes
  if (!objects || objects.generation === 0 || objects.count === 0) return undefined
  const suns = volume.suns ?? state.suns
  const count = volume.suns
    ? Math.min(volume.count ?? volume.suns.length, DFSH_MAX_LIGHTS)
    : listSuns(rt, volume.reach, state.suns)
  if (count === 0) return undefined
  dfshSettingsOf(rt, device.limits.maxTextureDimension2D)
  const programs = dfshPrograms(device)
  if (!dfshProgramsReady(programs, settings)) return undefined
  const entries = askShape(state, objects, suns, count)
  const view = ensureDfshView(state.dfsh, device, state.shape)
  if (!view) return undefined
  const store = ensureStore(state, device, view.shape.tiles, entries)
  if (!store) return undefined
  sizes.entries = entries
  sizes.tilesPerSun = view.shape.tiles * view.shape.tiles
  writeSunBlocks(suns, count, volume.eye, objects.count, options)
  device.queue.writeBuffer(view.params, 0, floats)
  device.queue.writeBuffer(store.params, 0, blocks)
  encodeSunLists(encoder, state, device, programs, view, store, objects, count)
  return meshShadowGroup(state.group, store, objects)
}
