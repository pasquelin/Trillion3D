import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import type { ClosureTiles } from '../../../visibility/closureTiles/closureTiles.ts'
import { closureRegionOf } from '../../../visibility/closureTiles/closureTilesWgsl.ts'
import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { buffers, groupOf, type GroupParts, type ViewProbeInputs } from './groupParts.ts'
import { RAYS_BINDINGS, RAYS_PROBES } from './importanceWgsl.ts'
import type { CastKernels, ViewProbeKernels } from './kernels.ts'
import { ADAPTIVE_BINDINGS, PLACE_BINDINGS } from './placeWgsl.ts'
import type { ViewProbeResources } from './resources.ts'
import { SCREEN_DATA_BINDINGS } from './screenDataWgsl.ts'
import { filterGroups, pixelGroups, traceGroups } from './traceGroups.ts'
import { occlusionTrianglesBinder } from './occlusionTriangles.ts'

/** The binding of the region of the closure `closure` of the closure tiles `tiles` (`closureRegionOf`), none where the view lists none. */
function regionBinding(
  tiles: ClosureTiles | undefined,
  closure: number,
): GPUBufferBinding | undefined {
  if (!tiles || closure >= tiles.closures) return undefined
  return { buffer: tiles.list, ...closureRegionOf(tiles.tiles, closure) }
}

/** The bind groups of every kernel for one parity of the history's turn about. */
export type ViewProbeGroups = ReturnType<typeof createGroups>

/** The placement and the screen data. */
function placeGroups(g: GroupParts, kernels: CastKernels) {
  const { device, r, inputs, last, common, probe, records, surface } = g
  return {
    place: groupOf(
      device,
      kernels.place,
      namedEntries(PLACE_BINDINGS.at, {
        ...common,
        ...surface,
        ...probe,
        ...buffers({
          pixels: r.pixels,
          mask: r.mask,
          counts: r.counts,
          indices: r.indices,
          args: r.args,
          tiles: r.tiles,
          pixelTiles: r.pixelList,
          occlusionTiles: r.occlusionList,
        }),
        vectors: inputs.vectors,
        historyInfo: r.info[last],
      }),
    ),
    /** The adaptive placement's, the list of the tiles with content read alone: the list its dispatches are driven by. */
    adaptive: groupOf(
      device,
      kernels.adaptive,
      namedEntries(ADAPTIVE_BINDINGS.at, {
        ...common,
        ...surface,
        ...probe,
        ...buffers({
          pixels: r.pixels,
          mask: r.mask,
          counts: r.counts,
          indices: r.indices,
          tiles: r.tiles,
        }),
        vectors: inputs.vectors,
      }),
    ),
    screenData: groupOf(
      device,
      kernels.screenData,
      namedEntries(SCREEN_DATA_BINDINGS.at, {
        ...common,
        ...records,
        ...surface,
        shading: r.shading[last],
        keptDepth: r.keptDepth[last],
        vectors: inputs.vectors,
        blue: inputs.blue,
        ...buffers({ brdf: r.brdf, disocclusion: r.disocclusion }),
      }),
    ),
  }
}

/** The directions of the rays. */
function rayGroups(g: GroupParts, kernels: CastKernels) {
  const { device, r, inputs, last, final, common, records } = g
  return {
    rays: groupOf(device, kernels.rays, [
      ...namedEntries(RAYS_BINDINGS.at, {
        ...common,
        ...records,
        historyInfo: r.info[last],
        historyGather: r.gather[final],
        ray: r.ray,
        blue: inputs.blue,
        cacheFinal: inputs.cacheFinal,
        cacheRaw: inputs.cacheRaw,
        cacheSky: inputs.cacheSky,
        cacheRecord: r.cacheRecord,
        vectors: inputs.vectors,
        ...buffers({
          brdf: r.brdf,
          bounceGrid: inputs.bounceGrid,
          lights: inputs.lights,
          lobes: inputs.cachePdf,
        }),
      }),
      { binding: RAYS_PROBES, resource: inputs.probes },
    ]),
  }
}

/** The groups of a frame of parity `turn` (0 or 1): this frame's resources are the turn's, the last frame's
 *  — the history — the other. `passes` is the spatial filter's count: its last pass writes the one of
 *  the two gathered textures the rays read next frame and the conversion reads now; `ranks` the uniform of each pass. */
function createGroups(
  device: GPUDevice,
  kernels: ViewProbeKernels,
  r: ViewProbeResources,
  inputs: ViewProbeInputs,
  turn: 0 | 1,
  ranks: GPUBuffer[],
) {
  const probe = { info: r.info[turn], normal: r.normal }
  const parts: GroupParts = {
    device,
    r,
    inputs,
    features: kernels.features,
    turn,
    last: (1 - turn) as 0 | 1,
    final: (ranks.length % 2) as 0 | 1,
    ranks,
    common: { params: { buffer: r.params } },
    probe,
    records: { ...probe, ...buffers({ counts: r.counts, pixels: r.pixels }) },
    surface: { normals: inputs.normals, flags: inputs.flags },
  }
  const { cast } = kernels
  /** The groups of the pixels of each closure past the first: the same kernels over the closure's own textures and its normals (`closureTextures`). */
  const closures = (r.closures?.sets ?? []).map((set, at) => {
    const own: GroupParts = {
      ...parts,
      r: { ...r, ...set },
      surface: { normals: inputs.closureNormals[at]!, flags: inputs.flags },
      closure: at + 1,
      overflow: regionBinding(inputs.closureTiles, at + 1),
    }
    return {
      ...pixelGroups(own, kernels),
      // The pass through the scene's triangles over the closure's overflow tiles, once its region of the closure tiles is there.
      occlusionTriangles: own.overflow ? occlusionTrianglesBinder(own) : undefined,
    }
  })
  return {
    ...pixelGroups(parts, kernels),
    /** The binder of the groups of the near occlusion cast through the scene's triangles (`occlusionTrianglesStageOf`). */
    occlusionTriangles: occlusionTrianglesBinder(parts),
    closures,
    /** The binders of the closures' passes through the scene's triangles over their overflow tiles, listed once (`occlusionTrianglesStageOf`). */
    closureOcclusionTriangles: closures.map((closure) => closure.occlusionTriangles),
    /** The groups of the kernels over the probes. */
    cast: {
      ...placeGroups(parts, cast),
      ...rayGroups(parts, cast),
      ...traceGroups(parts, cast),
      ...filterGroups(parts, cast),
    },
  }
}

/** The inputs that are one resource each, those of `ViewProbeInputs` but the field, the hit's and the closures' normals, which name several: a field added to the
 *  inputs and left out of this table fails the compile. The identity names them in this order. */
const INPUT_SLOT: Record<
  Exclude<keyof ViewProbeInputs, 'field' | 'hit' | 'fog' | 'closureNormals' | 'closureTiles'>,
  true
> = {
  normals: true,
  flags: true,
  lobes: true,
  base: true,
  emissiveAo: true,
  lights: true,
  bounceGrid: true,
  probes: true,
  vectors: true,
  blue: true,
  cacheFinal: true,
  cacheRaw: true,
  cacheSky: true,
  cachePdf: true,
  worlds: true,
  previous: true,
  movers: true,
}
const INPUT_KEYS = Object.keys(INPUT_SLOT) as (keyof typeof INPUT_SLOT)[]
/** The hit's resources the identity names after the inputs and the field's generation. */
const HIT_KEYS = ['tables', 'depth', 'final', 'grid', 'instances'] as const

/**
 * The groups of a view's kernels over its resources, one set for each turn of the history, made again only when what the image gives them
 * (`ViewProbeInputs`) was replaced — the G-buffer grew, the light buffer was replaced —: the function it returns takes the turn and
 * the inputs. A change of the spatial filter's passes makes the whole family again (`groupsOf`, `frame.ts`). The spatial filter has a pass
 * for each of `ranks`, the uniform of each holding its rank.
 */
export function createViewProbeGroups(
  device: GPUDevice,
  kernels: ViewProbeKernels,
  resources: ViewProbeResources,
  ranks: GPUBuffer[],
) {
  const identity = createWebgpuBindIdentity()
  const sets: (ViewProbeGroups | undefined)[] = [undefined, undefined]
  return (turn: 0 | 1, inputs: ViewProbeInputs) => {
    const { next } = identity
    let at = 0
    for (const key of INPUT_KEYS) next[at++] = inputs[key]
    next[at++] = inputs.fog.cubemap
    next[at++] = inputs.fog.sampler
    next[at++] = inputs.field.readGeneration
    for (const key of HIT_KEYS) next[at++] = inputs.hit[key]
    for (const normals of inputs.closureNormals) next[at++] = normals
    next[at++] = inputs.closureTiles?.list
    next.length = at
    if (identity.moved()) sets[0] = sets[1] = undefined
    return (sets[turn] ??= createGroups(device, kernels, resources, inputs, turn, ranks))
  }
}
