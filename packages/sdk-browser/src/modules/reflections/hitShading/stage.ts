import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import {
  isPending,
  isSwapped,
  REFLECTION_HIT_GROUP,
} from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { dagReadGroupEntries } from '../../../geometry/dag/shader/bindings.ts'
import { surfaceHitImprintsEntries } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import {
  hitShadingRuns,
  type HitShadingSettings,
} from '../../../../../sdk-core/src/contracts/hitShadingOptions.ts'
import { rayFogBindEntries } from '../../../lighting/rays/view/rayFog.ts'
import {
  litFits,
  reflectionHitWords,
  type ReflectionGrids,
} from '../../../lighting/reflections/grids.ts'
import {
  hardwareFinishLayout,
  hardwareFinishSceneLayout,
  hardwareLitLayout,
  REFLECTION_FOG_BINDINGS,
  REFLECTION_HARDWARE_SCENE,
  REFLECTION_INDIRECT_BINDINGS,
  REFLECTION_TRACE_BINDINGS as B,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import type { TraceInputs, TraceResources } from '../trace/traceGroups.ts'
import { REFLECTION_GROUP } from '../../../lighting/rays/view/viewLayout.ts'
import {
  litCompactLayout,
  litListGroups,
} from '../../../lighting/reflections/hitShading/kernels.ts'
import { hitShadingMaker } from './traceKernels.ts'
import {
  LIT_COMPACT_BINDINGS as C,
  LIT_PATH_HOST,
} from '../../../lighting/reflections/hitShading/litWgsl.ts'
import type { LightGridHolder } from '../../../lighting/rays/lightGrid/lightGridFrame.ts'
import type { LightGridTable } from '../../../lighting/rays/lightGrid/lightGridLights.ts'
import { lightProfileBindEntries } from '../../../lighting/lightProfile/profileBindings.ts'
import {
  encodeLitList,
  litRunBinder,
  type LitListArgs,
  type LitListGroups,
  type LitListKernels,
} from '../../../lighting/rays/hit/listPasses.ts'

/** The hit shading of an image: its kernels, and whether the traces are sorted by material. The one run a view keeps (`hitShadingRun`), written over each image. */
export interface HitShadingRun {
  kernels: ReturnType<ReturnType<typeof hitShadingMaker>>
  bucket: boolean
  /** The vertices a path of the hit shading holds at most (its reflection bounces over its refraction stretches). */
  vertices: number
  /** The reflection group of the first pass (`reflectionHitLayout`), which the second does not bind: the pass sets it, then the image's own (`depthGroup`). */
  group: GPUBindGroup
  /** The view's light grid (`../../rays/lightGrid/`), built once an image before the hits are lit. */
  grid: LightGridHolder
  /** The light grid of this image, the texture the first pass culls its lights with. */
  lightGrid: GPUTextureView
}

/** The run each view keeps, written over each image: nothing is allocated an image. It is read by the encoding of the same image, before another view's. */
const runs = new WeakMap<TraceResources, HitShadingRun>()

/** What each device was last told the hit shading does not fit it for (`hitShadingFits`): the grid's extent, the reflection bounces and the refraction events of the refusal. It is told again when that changes, and after the hit shading has fitted. */
const refused = new WeakMap<
  GPUDevice,
  { width: number; height: number; bounces: number; refractions: number }
>()

/** Whether the hit shading runs for an image of the grid `grid`: the settings ask for it and the buffers of the grid (`litFits`) fit one binding of the device. The option is refused, with a line in the console, where they do not: the reflections then keep the cache's light and the lit image, and the scene stage is made without the hit shading's code and record word. */
export function hitShadingFits(
  device: GPUDevice,
  settings: HitShadingSettings,
  grid: readonly [number, number],
) {
  if (!hitShadingRuns(settings)) return false
  if (litFits(device, grid, settings.vertices)) {
    refused.delete(device)
    return true
  }
  const told = refused.get(device)
  if (
    told?.width !== grid[0] ||
    told.height !== grid[1] ||
    told.bounces !== settings.bounces ||
    told.refractions !== settings.refractions
  ) {
    refused.set(device, {
      width: grid[0],
      height: grid[1],
      bounces: settings.bounces,
      refractions: settings.refractions,
    })
    const bytes = Math.min(device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize)
    console.warn(
      `reflection hit shading refused: a grid of ${grid[0]} x ${grid[1]} texels with ${settings.bounces} reflection bounce${settings.bounces === 1 ? '' : 's'} over ${settings.refractions + 1} refraction stretch${settings.refractions === 0 ? '' : 'es'} a path needs more than the ${bytes >> 20} MB a storage binding of this device holds (min of maxStorageBufferBindingSize and maxBufferSize); lower reflectionMaxBounces or reflectionMaxRefractionBounces, use a coarser reflection level or a smaller image`,
    )
  }
  return false
}

/** The hit shading of this image where it runs (`hitShadingFits`: `group` is the reflection group of its first pass, given only then), the scene stage casts its rays through the scene's triangles (`rays`) and the kernels are compiled — swapped in (`isSwapped`): the session's first image waits for them, a page's read too, and their landing draws the view again. */
export function hitShadingRun(
  reflection: TraceResources,
  settings: HitShadingSettings,
  rays: SceneRays | undefined,
  light: LightAtlasFormat,
  group: GPUBindGroup | undefined,
  grid: LightGridHolder,
  lights: LightGridTable,
  image: number,
): HitShadingRun | undefined {
  if (!group || !rays) return undefined
  const kernels = rays.sceneTrace.maskHold.use(
    'hit shading',
    light,
    hitShadingMaker(reflection.device, light),
    isSwapped,
    isPending,
    REFLECTION_HIT_GROUP,
  )?.kernel
  if (!kernels?.ready) return undefined
  // The grid of the image's lights: built by the first encoding of the image (`encodeHitShading`).
  const lightGrid = grid.prepare(lights, settings.lightGrid, image)
  const held = runs.get(reflection)
  if (!held) {
    const made = {
      kernels,
      bucket: settings.bucket,
      vertices: settings.vertices,
      group,
      grid,
      lightGrid,
    }
    runs.set(reflection, made)
    return made
  }
  held.kernels = kernels
  held.bucket = settings.bucket
  held.vertices = settings.vertices
  held.group = group
  held.grid = grid
  held.lightGrid = lightGrid
  return held
}

/** The bind groups of one surface's hit shading, with what they were made over. */
interface LitGroups {
  readonly identity: ReturnType<typeof createWebgpuBindIdentity>
  /** The grid width last written to the parameters (`encodeHitShading`). */
  width?: number
  groups?: LitListGroups
}
const held = new WeakMap<object, LitGroups>()
/** The run of each list (`encodeLitList`) — the surface's, each closure's past the first —, by its
 *  grids, written over each image and used by the encoding of the same image: a view's grids, which
 *  its session holds, hold its run, and a closed session's goes with it. */
const binders = new WeakMap<
  ReflectionGrids,
  ReturnType<typeof litRunBinder<LitListKernels, LitListArgs>>
>()

/** A closure past the first as the hit shading lights its traces: its grids and the pixels it traces for (the first closure's kernels, the closure's textures). */
export interface LitSide {
  readonly grids: ReflectionGrids
  readonly pixels: { flags: GPUTextureView; normals: GPUTextureView; lobes: GPUTextureView }
}
/** The parameters' words, written from when the grid's width changes. */
const PARAMS = new Uint32Array(4)

function groupsOf(
  reflection: TraceResources,
  inputs: TraceInputs,
  rays: SceneRays,
  light: LightAtlasFormat,
  own: ReflectionGrids,
  grid: readonly [number, number],
  vertices: number,
  pixels: { flags: GPUTextureView; normals: GPUTextureView; lobes: GPUTextureView },
  maskedScene: GPUBindGroup,
  lightGrid: GPUTextureView,
): LitListGroups {
  const { device } = reflection
  const lit = own.lit(grid, vertices)
  let state = held.get(lit)
  if (!state) held.set(lit, (state = { identity: createWebgpuBindIdentity() }))
  const { hit } = inputs
  const { views, sceneTrace } = rays
  const hits = own.hits(reflectionHitWords(true), grid)
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { next } = state.identity
  let n = 0
  // The layouts follow the device and the light's format: `light` names them.
  next[n++] = light
  next[n++] = own.refined
  next[n++] = hits
  next[n++] = own.rays
  next[n++] = own.fresh
  next[n++] = pixels.flags
  next[n++] = pixels.normals
  next[n++] = pixels.lobes
  next[n++] = inputs.lights
  next[n++] = inputs.vectors
  next[n++] = reflection.depthView
  next[n++] = inputs.lightPattern
  next[n++] = inputs.lightProfile.view
  next[n++] = inputs.lightProfile.sampler
  next[n++] = lightGrid
  next[n++] = inputs.fog.cubemap
  next[n++] = inputs.fog.sampler
  next[n++] = hit.tables
  next[n++] = hit.depth
  next[n++] = hit.indirect
  next[n++] = hit.feedback
  next[n++] = hit.instances
  next[n++] = views.nodes
  next[n++] = views.frames
  next[n++] = views.worlds
  next[n++] = views.tree
  next[n++] = sceneTrace.params
  if (next.length !== n) next.length = n
  // The scene trace's group of the first pass follows the image (its masks), outside the groups kept.
  if (!state.identity.moved() && state.groups) {
    state.groups.scene = maskedScene
    return state.groups
  }
  const buffer = (b: GPUBuffer) => ({ buffer: b })
  const listed = (binding: number, resource: GPUBindingResource) => ({ binding, resource })
  const lists = [
    listed(B.litList, buffer(lit.list)),
    listed(B.litSorted, buffer(lit.sorted)),
    listed(B.litRadiance, buffer(lit.radiance)),
  ]
  const group = (layout: GPUBindGroupLayout, entries: GPUBindGroupEntry[]) =>
    device.createBindGroup({ layout, entries })
  const materials = lit.materials.createView()
  return (state.groups = {
    compact: group(litCompactLayout(device), [
      listed(C.params, buffer(lit.params)),
      listed(C.pending, buffer(own.refined)),
      listed(C.hits, buffer(hits)),
      listed(C.list, buffer(lit.list)),
      listed(C.materials, materials),
    ]),
    ...litListGroups(device, lit, materials),
    direct: group(hardwareLitLayout(device), [
      ...namedEntries(B, {
        flags: pixels.flags,
        normals: pixels.normals,
        lobes: pixels.lobes,
        rays: own.rays,
        lights: buffer(inputs.lights),
        hits: buffer(hits),
      }),
      ...dagReadGroupEntries(views),
      ...lists,
      listed(B.litFunction, inputs.lightPattern),
      listed(B.litGrid, lightGrid),
      ...lightProfileBindEntries(LIT_PATH_HOST.lightProfile, inputs.lightProfile),
    ]),
    scene: maskedScene,
    finish: group(hardwareFinishLayout(device, light), [
      ...namedEntries(B, {
        flags: pixels.flags,
        normals: pixels.normals,
        lobes: pixels.lobes,
        rays: own.rays,
        lights: buffer(inputs.lights),
        vectors: inputs.vectors,
        depthHistory: reflection.depthView,
        traceOut: own.fresh,
      }),
      ...surfaceHitImprintsEntries(REFLECTION_INDIRECT_BINDINGS, hit),
      ...rayFogBindEntries(REFLECTION_FOG_BINDINGS, true, inputs.fog),
      listed(B.hits, buffer(hits)),
      ...lists,
    ]),
    finishScene: group(hardwareFinishSceneLayout(device), [
      listed(REFLECTION_HARDWARE_SCENE.first, buffer(sceneTrace.params)),
    ]),
  })
}

/** The head of each surface's list of traces to light, emptied for an image (the count is its first word), on the commands of `encoder`. */
export function resetHitShading(
  encoder: GPUCommandEncoder,
  reflection: TraceResources,
  grid: readonly [number, number],
  vertices: number,
  closures: readonly LitSide[] = [],
) {
  encoder.clearBuffer(reflection.grids.lit(grid, vertices).list, 0, 4)
  for (const { grids } of closures) encoder.clearBuffer(grids.lit(grid, vertices).list, 0, 4)
}

/**
 * THE HIT SHADING OF A SURFACE'S TRACES in the open compute pass `pass` (the reflection group is set): the rays whose hit the scene stage marked (`REFLECTION_HIT_SHADED`) are
 * collected from the list of the rays it answered (`litCompact`), sorted by the material of their hit (the sort, `sortWgsl.ts`; the list as it stands where the materials are not
 * bucketed), lit where they stand (`litDirect`: the hit's material, the lights and their shadow rays) and finished (`litFinish`: the cache's indirect light, the fog, the fresh grid).
 * The first pass binds the reflection group of `run.group` (without the lit image), the second the image's own, `depthGroup`. `maskedScene` is the scene trace's group (with its any-hit test) of the first pass; the second pass binds the trace's parameters alone. `grid` is the grid this image uses (`usedAxis`, `ReflectionView.grid`).
 */
export function encodeHitShading(
  pass: GPUComputePassEncoder,
  run: HitShadingRun,
  reflection: TraceResources,
  inputs: TraceInputs,
  rays: SceneRays,
  side: 'opaque' | LitSide,
  scene: { maskedScene: GPUBindGroup },
  grid: readonly [number, number],
  depthGroup: GPUBindGroup,
) {
  const closure = typeof side === 'object' ? side : undefined
  const own = closure ? closure.grids : reflection.grids
  const pixels = closure ? closure.pixels : inputs
  const lit = own.lit(grid, run.vertices)
  const groups = groupsOf(
    reflection,
    inputs,
    rays,
    run.kernels.light,
    own,
    grid,
    run.vertices,
    pixels,
    scene.maskedScene,
    run.lightGrid,
  )
  // The pitch of the hits' records is this image's grid width: written when it changes.
  const state = held.get(lit)!
  if (state.width !== grid[0]) {
    PARAMS[0] = grid[0]!
    reflection.device.queue.writeBuffer(lit.params, 0, PARAMS)
    state.width = grid[0]
  }
  let binder = binders.get(own)
  if (!binder) {
    binder = litRunBinder<LitListKernels, LitListArgs>(REFLECTION_HARDWARE_SCENE.group)
    binders.set(own, binder)
  }
  const bound = binder(run.kernels.opaque, lit, groups, run.bucket)
  // The first pass binds the reflection group of the run (without the lit image), the second the image's own.
  const view = (bound.view ??= { index: REFLECTION_GROUP, direct: run.group, finish: depthGroup })
  view.direct = run.group
  view.finish = depthGroup
  // The light grid is built once an image, in the first encoding of a list, before its hits are lit.
  bound.grid = run.grid
  encodeLitList(pass, bound, own.refined)
}
