import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import type { GlobalFieldRead } from '../../../lighting/distanceField/view.ts'
import type { FrontLayer } from '../../../lighting/reflections/frontLayer.ts'
import type { ReflectionCensus } from '../../../lighting/reflections/census.ts'
import type { ReflectionGrids } from '../../../lighting/reflections/grids.ts'
import type { ClosureSide, ClosureSides } from '../../../lighting/reflections/closureSides.ts'
import {
  surfaceHitImprintsEntries,
  surfaceHitEntries,
  type SurfaceHitResources,
} from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import type { LightProfileResources } from '../../../lighting/lightProfile/profileBindings.ts'
import type { TraceGroups } from '../../../lighting/reflections/traceState.ts'
import { rayFogBindEntries, type RayFogRead } from '../../../lighting/rays/view/rayFog.ts'
import {
  REFLECTION_FOG_BINDINGS,
  REFLECTION_HIT_BINDINGS,
  REFLECTION_TRACE_BINDINGS,
  traceLayouts,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import type { MoverListRun } from '../../../lighting/movers/moverList.ts'

/** What the trace reads of the frame: its surface targets, the lights, the world field its scene stage marches and the surface atlas its hits are read in. */
export type TraceInputs = {
  flags: GPUTextureView
  normals: GPUTextureView
  lobes: GPUTextureView
  /** The normal and roughness of each closure past the first (`SurfaceBuffer.closureNormals`): what the traced reflections of those closures read; none for a record of one closure. */
  closureNormals?: readonly GPUTextureView[]
  lights: GPUBuffer
  /** The fog's own cubemap and the sampler it is read through, which tint the height fog the scene stage lays over a ray (`reflectionFogged`):
   *  the stand-in white cube while the fog has none. */
  fog: RayFogRead
  /** The world field the scene stage's rays are marched through (`reflectionField`). */
  field: GlobalFieldRead
  /** The surface atlas and the object grid the scene stage's hits are read in (`createHitImprints().resources`). */
  hit: SurfaceHitResources
  /** The surfaces' vectors of the image, which the accumulation reprojects a moving surface's history by
   *  (`../../../lighting/bounce/viewProbes/vectorSource.ts`); the view's stand-in of none where the velocity stage drew none. */
  vectors: GPUTextureView
  /** The layers' motion target of the view's set (`layerMotionTarget`), which the accumulation reads where the view says the last image
   *  drew it as the layers' own motion (`frontStillAt`); the reflection's stand-in where the set holds none. */
  layerMotion: GPUTextureView
  /** The movers' list every reader binds (`moverListBuffer`), which the accumulation reads where the view says it holds this image's movers
   *  (`reflectionMoversListed`). */
  movers: GPUBuffer
  /** This image's listing of the movers (`moverListRun`), encoded before the accumulation where no reader encoded it yet: none where no pose
   *  moved or the trace does not run. */
  moverRun?: MoverListRun
  /** Whether a hit no imprint lights may cast a ray to the forward sun (`mirrorSunCasts`): not when absent. */
  sunCast?: boolean
  /** The blue noise the ray generation draws a ray's direction from (`noiseViewOn`: the engine's
   *  once asked, a neutral texel before). */
  blue: GPUTextureView
  /** The atlas of the light patterns and the one of the light profiles the hit shading's first pass reads (`litDirect`): the stand-ins while the scene has none. */
  lightPattern: GPUTextureView
  lightProfile: LightProfileResources
  /** The scene trace the image's lighting made for rays through the scene's triangles (`sceneRaysOf`), where the scene stage casts them: none otherwise. */
  rays?: SceneRays
}

/** The pixels the closure side `side` past the first is traced over: its flags, the normals the frame binds of it and its lobes; none
 *  where the frame binds no normals of it. */
export function closurePixelsOf(side: ClosureSide, inputs: TraceInputs) {
  const normals = inputs.closureNormals?.[side.closure - 1]
  return normals && { flags: side.flagsView, normals, lobes: side.lobesView }
}

/** The kernels a surface runs, in their order (`trace.ts`): the ray generation and the screen stage over its tracing tiles
 *  and the clear over the unused ones, the scene stage over the rays the screen stage missed, the last
 *  pass's clear over the clear tiles, then the resolve, the accumulation and the last pass over the
 *  resolve tiles. */
export const KERNELS = [
  'generate',
  'screen',
  'clearTracing',
  'scene',
  'clear',
  'resolve',
  'temporal',
  'bilateral',
] as const
type Kernel = (typeof KERNELS)[number]

/** The layouts of the trace's groups 0: the classification's and each kernel's (`traceLayouts`). */
export type TraceLayouts = ReturnType<typeof traceLayouts>

/** Resources by their names in the table (`REFLECTION_TRACE_BINDINGS`). */
type Named = Partial<Record<keyof typeof REFLECTION_TRACE_BINDINGS, GPUBindingResource>>

/** What a ray reads of the scene: the scene stage's whole, and the meshes' trace's, which finds its hit without the global field. */
type SceneEntries = { all: GPUBindGroupEntry[]; meshes: GPUBindGroupEntry[] }

/** A surface's groups, the classification's and each kernel's, for each parity of the history's turn
 *  about: what a view's trace groups hold of each surface (`TraceGroups`,
 *  `../../../lighting/reflections/traceState.ts`). */
export type SurfaceGroups = Record<
  Kernel | 'classify' | 'meshCompact' | 'meshTrace',
  GPUBindGroup[]
>

/** What a view's trace holds: the target the opaque last pass writes, the opaque surface's resolved pixels (the front surface's are its own once it reflects), the opaque surface's grids, the counters its rays add to
 *  (`../../../lighting/reflections/census.ts`, none where nothing is counted), the transparents' front layer and its groups. */
export type TraceResources = {
  device: GPUDevice
  targetView: GPUTextureView
  resolvedView: GPUTextureView
  /** The depth the march walked in the last image the trace ran on (`reflectionKeptDepth`, `../../../lighting/reflections/past.ts`): the opaque one, a covering pane folded over it where the image folds the transparents. */
  depthView: GPUTextureView
  grids: ReflectionGrids
  census: ReflectionCensus
  front: Pick<FrontLayer, 'views' | 'grids'>
  /** The traced reflections of the closures past the first (`../../../lighting/reflections/closureSides.ts`): their textures and grids, each traced as the opaque surface is, over its own pixels. */
  closureSides?: ClosureSides
  trace: TraceGroups
}

/** A buffer as a binding resource. */
const list = (buffer: GPUBuffer) => ({ buffer })

/** The classification's group at the history's parity `parity`: the surface's pixels, the four lists it fills, and the marks of the tiles a
 *  clear left empty (`grids.emptyMarks` over the resolved pixels `resolved`): the resolved pixels', and the history's of that parity, the one its
 *  clear writes. */
function classifyGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  surface: { flags: GPUTextureView; normals: GPUTextureView; lobes: GPUTextureView },
  grids: ReflectionGrids,
  resolved: GPUTextureView,
  parity: number,
) {
  const empty = grids.emptyMarks(resolved)
  return device.createBindGroup({
    layout,
    entries: namedEntries(REFLECTION_TRACE_BINDINGS, {
      flags: surface.flags,
      normals: surface.normals,
      lobes: surface.lobes,
      tracingOut: list(grids.tracing),
      clearTracingOut: list(grids.clearTracing),
      resolveOut: list(grids.resolve),
      clearOut: list(grids.clear),
      emptyResolved: empty.resolved,
      emptyHistory: empty.history[parity],
    }),
  })
}

/** What the groups of one surface are made over. */
interface SurfaceKit {
  readonly device: GPUDevice
  readonly layouts: TraceLayouts
  readonly scene: Named
  readonly surface: { flags: GPUTextureView; normals: GPUTextureView; lobes: GPUTextureView }
  readonly grids: ReflectionGrids
  readonly resolved: GPUTextureView
  /** The surfaces' vectors of the image, and the depth of the last image: where a screen hit stood in it (`../../../lighting/reflections/past.ts`). */
  readonly past: Named
  readonly field: Named
  /** A group over `layout` naming `named` and `more`. The rays are sampled (`raysRead`) but by their
   *  writers and readers as storage, the ray generation, the screen and scene stages and the clear of the unused tracing tiles. */
  readonly group: (
    layout: GPUBindGroupLayout,
    named: Named,
    more?: GPUBindGroupEntry[],
  ) => GPUBindGroup
}

const parities = (make: (p: number) => GPUBindGroup) => [make(0), make(1)]
// A group that names no history is the same at both parities: made once, served at both.
const shared = (group: GPUBindGroup) => [group, group]

/** The groups of the classification and of the kernels that trace: the ray generation, the screen stage, the clear of the
 *  unused tracing tiles and the scene stage. The classification fills the four lists and keeps the marks of the empty tiles of its parity's
 *  history; the ray generation draws the rays of the texels of the tracing tiles into the ray texture and lists those it sends whole to the
 *  scene's triangles; the screen stage — reading them as the storage they are written through — writes the fresh grid of the rays it hit and
 *  lists the rays it missed, which the scene stage finishes into the fresh grid. */
function tracingGroups(kit: SurfaceKit, sceneEntries: SceneEntries) {
  const { device, layouts, scene, surface, grids, field, past, group } = kit
  const { rays } = grids
  return {
    classify: parities((p) =>
      classifyGroup(device, layouts.classify, surface, grids, kit.resolved, p),
    ),
    generate: shared(
      group(layouts.generate, {
        rays,
        ...field,
        tiles: list(grids.tracing),
        blue: scene.blue,
        triangleRaysOut: list(grids.triangleRays),
      }),
    ),
    screen: shared(
      group(layouts.screen, {
        rays,
        ...field,
        ...past,
        tiles: list(grids.tracing),
        traceOut: grids.fresh,
        pendingOut: list(grids.pending),
        ...(scene.census && { census: scene.census }),
      }),
    ),
    clearTracing: shared(group(layouts.clearTracing, { rays, tiles: list(grids.clearTracing) })),
    scene: shared(
      group(
        layouts.scene,
        {
          lights: scene.lights,
          ...(scene.census && { census: scene.census }),
          ...past,
          rays,
          traceOut: grids.fresh,
          pendingIn: list(grids.pending),
        },
        sceneEntries.all,
      ),
    ),
    // The meshes' fields stage (`meshes.ts`): the list of the rays the screen missed, bound to write, and what its trace writes and reads.
    meshCompact: shared(group(layouts.meshCompact, { rays, pendingMesh: list(grids.pending) })),
    meshTrace: shared(
      group(
        layouts.meshTrace,
        {
          lights: scene.lights,
          rays,
          traceOut: grids.fresh,
          pendingMesh: list(grids.pending),
          movers: scene.movers,
        },
        sceneEntries.meshes,
      ),
    ),
  }
}

/** The groups of the kernels that resolve: the clear of the clear tiles empties the resolved pixels and
 *  the history the accumulation writes, the resolve reads the fresh grid into the resolved pixels, the
 *  accumulation reads them and the last history into the other, and the last pass reads both. */
function resolvingGroups(
  kit: SurfaceKit,
  { vectors, layerMotion }: Pick<SurfacesShare, 'vectors' | 'layerMotion'>,
  last: { bilateral: GPUBindGroupLayout; clear: GPUBindGroupLayout; out: Named },
) {
  const { layouts, scene, grids, resolved, field, group } = kit
  const { history } = grids
  const resolve = list(grids.resolve)
  return {
    clear: parities((p) =>
      group(last.clear, {
        ...field,
        ...last.out,
        tiles: list(grids.clear),
        resolvedOut: resolved,
        historyOut: history[p],
      }),
    ),
    resolve: shared(
      group(layouts.resolve, {
        ...field,
        tiles: resolve,
        freshIn: grids.fresh,
        resolvedOut: resolved,
        movers: scene.movers,
      }),
    ),
    temporal: parities((p) =>
      group(layouts.temporal, {
        tiles: resolve,
        freshIn: grids.fresh,
        temporalIn: resolved,
        vectors,
        layerMotion,
        movers: scene.movers,
        historyIn: history[1 - p],
        historyOut: history[p],
      }),
    ),
    bilateral: parities((p) =>
      group(last.bilateral, {
        ...field,
        ...last.out,
        tiles: resolve,
        temporalIn: resolved,
        bilateralIn: history[p],
      }),
    ),
  }
}

/** What every surface's groups are made over. */
type SurfacesShare = {
  device: GPUDevice
  layouts: TraceLayouts
  scene: Named
  sceneEntries: SceneEntries
  vectors: GPUTextureView
  layerMotion: GPUTextureView
  depth: GPUTextureView
}

/** The groups of one surface — its targets `surface`, its grids `grids` — over the resolved pixels
 *  `resolved`, for both parities: the classification's and each kernel's, the last pass and its clear
 *  writing `out` through their layouts `last`. */
function surfaceGroups(
  share: SurfacesShare,
  surface: { flags: GPUTextureView; normals: GPUTextureView; lobes: GPUTextureView },
  grids: ReflectionGrids,
  resolved: GPUTextureView,
  last: { bilateral: GPUBindGroupLayout; clear: GPUBindGroupLayout; out: Named },
): SurfaceGroups {
  const { device, layouts, scene, sceneEntries, vectors, depth } = share
  const { flags, normals, lobes } = surface
  const { rays } = grids
  const kit: SurfaceKit = {
    device,
    layouts,
    scene,
    surface,
    grids,
    resolved,
    past: { vectors, depthHistory: depth },
    field: { lights: scene.lights },
    group: (layout, named, more = []) =>
      device.createBindGroup({
        layout,
        entries: [
          ...namedEntries(REFLECTION_TRACE_BINDINGS, {
            flags,
            normals,
            lobes,
            ...(named.rays ? {} : { raysRead: rays }),
            ...named,
          }),
          ...more,
        ],
      }),
  }
  return { ...tracingGroups(kit, sceneEntries), ...resolvingGroups(kit, share, last) }
}

/** The resources the trace's groups name, recorded in the identity they are made again when it moves. */
function recordGroupInputs(reflection: TraceResources, stages: object, inputs: TraceInputs) {
  const { targetView, resolvedView, depthView, grids, trace, front, census } = reflection
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { next } = trace.identity
  let n = 0
  next[n++] = stages
  next[n++] = targetView
  next[n++] = resolvedView
  next[n++] = depthView
  next[n++] = grids
  next[n++] = front.grids
  next[n++] = front.views.flags
  next[n++] = census.buffer
  next[n++] = front.views.normals
  next[n++] = front.views.lobes
  next[n++] = front.views.traced
  next[n++] = inputs.flags
  next[n++] = front.views.resolved
  next[n++] = inputs.normals
  next[n++] = inputs.lobes
  next[n++] = inputs.lights
  next[n++] = inputs.fog.cubemap
  next[n++] = inputs.fog.sampler
  next[n++] = inputs.field
  next[n++] = inputs.field.readGeneration
  next[n++] = inputs.vectors
  next[n++] = inputs.blue
  next[n++] = inputs.layerMotion
  next[n++] = inputs.movers
  const { hit } = inputs
  next[n++] = hit.tables
  next[n++] = hit.depth
  next[n++] = hit.final
  next[n++] = hit.feedback
  next[n++] = hit.grid
  next[n++] = hit.instances
  const sides = reflection.closureSides?.sides
  if (sides)
    for (let at = 0; at < sides.length; at++) {
      const side = sides[at]
      next[n++] = side.flagsView
      next[n++] = side.resolvedView
      next[n++] = side.targetView
      next[n++] = side.grids
    }
  const normals = inputs.closureNormals
  if (normals) for (let at = 0; at < normals.length; at++) next[n++] = normals[at]
  if (next.length !== n) next.length = n
}

/** The bind groups of `reflection`'s trace over `inputs` on `layouts`, made again when a resource
 *  they name is not the one they were made over (`stages`, the pipelines they serve, among them). */
export function traceGroups(
  reflection: TraceResources,
  stages: object,
  layouts: TraceLayouts,
  inputs: TraceInputs,
) {
  const { trace } = reflection
  recordGroupInputs(reflection, stages, inputs)
  if (!trace.identity.moved() && trace.groups) return trace.groups
  return (trace.groups = buildTraceGroups(reflection, layouts, inputs))
}

/** The bind groups of `reflection`'s trace over `inputs` on `layouts`, made anew: the depth kept,
 *  the opaque surface's, the front's and each closure's past the first. */
function buildTraceGroups(reflection: TraceResources, layouts: TraceLayouts, inputs: TraceInputs) {
  const { device, targetView, resolvedView, depthView, grids, front, census } = reflection
  // What a ray reads of the scene, the scene stage's; the movers' list, the meshes' fields stage's and the accumulation's.
  const scene: Named = {
    lights: { buffer: inputs.lights },
    movers: { buffer: inputs.movers },
    blue: inputs.blue,
    ...(census.buffer && { census: { buffer: census.buffer } }),
  }
  const fog = rayFogBindEntries(REFLECTION_FOG_BINDINGS, true, inputs.fog)
  const share: SurfacesShare = {
    device,
    layouts,
    scene,
    sceneEntries: {
      all: [...surfaceHitEntries(REFLECTION_HIT_BINDINGS, inputs.field, inputs.hit), ...fog],
      meshes: [...surfaceHitImprintsEntries(REFLECTION_HIT_BINDINGS, inputs.hit), ...fog],
    },
    vectors: inputs.vectors,
    layerMotion: inputs.layerMotion,
    depth: depthView,
  }
  return {
    // The kernel that keeps this image's depth for the next image's hits (`../../../lighting/reflections/past.ts`).
    keepDepth: device.createBindGroup({
      layout: layouts.keepDepth,
      entries: [{ binding: REFLECTION_TRACE_BINDINGS.depthKeep, resource: depthView }],
    }),
    opaque: surfaceGroups(share, inputs, grids, resolvedView, {
      bilateral: layouts.bilateral,
      clear: layouts.clear,
      out: { target: targetView },
    }),
    // Its own resolved pixels once it reflects: the accumulation of the opaque surface reads its own after the front's resolve ran, in another pass.
    front: surfaceGroups(share, front.views, front.grids, front.views.resolved ?? resolvedView, {
      bilateral: layouts.bilateralFront,
      clear: layouts.clearFront,
      out: { frontTarget: front.views.traced },
    }),
    // A closure past the first is traced as the opaque surface is, the kernels the same, over the textures of its own
    // and its two layers of the reflection target.
    closures: (reflection.closureSides?.sides ?? []).map((side) => {
      const pixels = closurePixelsOf(side, inputs)
      return (
        pixels &&
        surfaceGroups(share, pixels, side.grids, side.resolvedView, {
          bilateral: layouts.bilateral,
          clear: layouts.clear,
          out: { target: side.targetView },
        })
      )
    }),
  }
}
