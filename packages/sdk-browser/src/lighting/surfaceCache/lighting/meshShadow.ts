import type { SurfaceCacheSettings } from '../../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import type { HeldGroup } from '../../../gpu/bind/bindIdentity.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { vsmMapSettings } from '../../shadows/vsm/frame/vsmMapSettings.ts'
import { objectCapacity } from '../../rays/meshTrace/gridPasses.ts'
import { createVolumeBounds } from '../../distanceField/shadow/bounds.ts'
import {
  createDfshState,
  encodeShadowTiles,
  type DfshState,
  type SunList,
} from '../../distanceField/shadow/frame.ts'
import { dfshLightGroups, releaseDfshGroups } from '../../distanceField/shadow/groups.ts'
import {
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
import type { MeshFieldScene } from '../../distanceField/meshFieldScene.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { EYE_CENTRE, listSuns, type HeldSun, type ListedSun } from './meshShadowSuns.ts'
import {
  ensureStore,
  listRegions,
  meshListsGroup,
  meshShadowGroup,
  releaseListsGroup,
  type ListStore,
  type MeshListsGroup,
  type SunStore,
} from './meshShadowStore.ts'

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
  /** That group and what it was made of, held with the lists and let go with them (`listsBindGroup`). */
  readonly held: HeldGroup
}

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
  readonly group: MeshListsGroup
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
  group: meshListsGroup(),
})

/** Gives the memory of the lists back: the state holds none after, nor groups over it. Retired with
 *  the image that may still name them; `replaced`: the device was replaced, they go at once. */
export function releaseMeshShadow(state: MeshShadowState, replaced = false) {
  state.dfsh.view?.dispose(replaced)
  state.dfsh.view = undefined
  releaseDfshGroups(state.dfsh.groups)
  state.store?.dispose(replaced)
  state.store = undefined
  releaseListsGroup(state.group)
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
