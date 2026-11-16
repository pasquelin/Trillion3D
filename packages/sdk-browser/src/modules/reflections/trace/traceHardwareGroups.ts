import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { dagReadGroupEntries } from '../../../geometry/dag/shader/bindings.ts'
import { surfaceHitImprintsEntries } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { reflectionHitWords, type ReflectionGrids } from '../../../lighting/reflections/grids.ts'
import { rayFogBindEntries } from '../../../lighting/rays/view/rayFog.ts'
import {
  hardwareHitLayout,
  hardwareMaskedTraceLayout,
  hardwareSceneLayout,
  hardwareTraceLayout,
  REFLECTION_FOG_BINDINGS,
  REFLECTION_HARDWARE_SCENE,
  REFLECTION_HIT_BINDINGS,
  REFLECTION_TRACE_BINDINGS,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import type { TraceInputs, TraceResources } from './traceGroups.ts'

/** The groups of the scene stage that casts its rays through the scene's triangles (`../sceneTraceHardware.ts`): for the answer and for the trace of the rays, the opaque surface's, each closure's and the
 *  scene trace's, with what they were made over; what a view's hardware scene groups hold once made (`TraceGroups.hardware`,
 *  `../../../lighting/reflections/traceState.ts`). */
export type HardwareGroups = {
  opaque: GPUBindGroup
  scene: GPUBindGroup
  /** The trace's group 0, and its scene trace group with the any-hit test. */
  hits: GPUBindGroup
  maskedScene: GPUBindGroup
  /** The answer's and the trace's groups of each closure past the first (`TraceResources.closureSides`), in their order; none for one whose normals the frame does not bind. */
  closures: ({ surface: GPUBindGroup; hits: GPUBindGroup } | undefined)[]
}

/** The closure sides of a view that has none past the first: one list, never written. */
const NO_SIDES: NonNullable<TraceResources['closureSides']>['sides'] = []

/** The textures of a surface's pixels both groups of a surface bind. */
type SurfacePixels = { flags: GPUTextureView; normals: GPUTextureView; lobes: GPUTextureView }

/**
 * The groups of the scene stage over the image's scene trace `rays` (`SceneRays`): group 0 of each surface, the scene stage's own
 * (`hardwareSceneLayout`) — the surface's pixels, its rays, the lights, the fog's cubemap, the surfaces' vectors and the last image's depth, the fresh grid, the
 * rays missed and what a hit reads of the surface atlas —, and the scene trace's
 * (`hardwareTraceLayout`): the surfaces' made again only when a resource they name is not the one they were made over, the scene trace's
 * by its own binder (`sceneTraceGroupBinder`), which keeps it while its layout and buffers stay. `lit`: whether the stage keeps the key of a hit's
 * material; `grid`, the grid the image uses: both size the hits' buffers.
 */
export function hardwareTraceGroups(
  reflection: TraceResources,
  inputs: TraceInputs,
  rays: SceneRays,
  light: LightAtlasFormat,
  lit: boolean,
  grid: readonly [number, number],
): HardwareGroups {
  const words = reflectionHitWords(lit)
  const { device, grids, trace } = reflection
  const layout = hardwareSceneLayout(device, light)
  const { identity } = trace.hardware
  const { sceneTrace, views } = rays
  const { hit } = inputs
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { next } = identity
  let n = 0
  next[n++] = layout
  next[n++] = grids
  next[n++] = inputs.flags
  next[n++] = inputs.normals
  next[n++] = inputs.lobes
  next[n++] = inputs.lights
  next[n++] = inputs.fog.cubemap
  next[n++] = inputs.fog.sampler
  next[n++] = inputs.vectors
  next[n++] = reflection.depthView
  next[n++] = hit.tables
  next[n++] = hit.depth
  next[n++] = hit.final
  next[n++] = hit.feedback
  next[n++] = hit.instances
  next[n++] = grids.hits(words, grid)
  const sides = reflection.closureSides?.sides ?? NO_SIDES
  for (let at = 0; at < sides.length; at++) {
    const side = sides[at]
    next[n++] = side.flagsView
    next[n++] = side.grids.hits(words, grid)
    next[n++] = inputs.closureNormals?.[side.closure - 1]
  }
  // The cut's tables the trace of the rays binds (`dagReadGroupEntries`).
  next[n++] = views.nodes
  next[n++] = views.frames
  next[n++] = views.worlds
  next[n++] = views.tree
  if (next.length !== n) next.length = n
  const scene = trace.hardware.sceneGroup(
    hardwareTraceLayout(device),
    sceneTrace,
    REFLECTION_HARDWARE_SCENE.first,
  )
  const maskedScene = trace.hardware.maskedSceneGroup(
    hardwareMaskedTraceLayout(device),
    sceneTrace,
    REFLECTION_HARDWARE_SCENE.first,
  )
  const held = trace.hardware.groups
  if (!identity.moved() && held) {
    held.scene = scene
    held.maskedScene = maskedScene
    return held
  }
  const surface = (pixels: SurfacePixels, own: ReflectionGrids) =>
    device.createBindGroup({
      layout,
      entries: [
        ...namedEntries(REFLECTION_TRACE_BINDINGS, {
          flags: pixels.flags,
          normals: pixels.normals,
          lobes: pixels.lobes,
          rays: own.rays,
          lights: { buffer: inputs.lights },
          vectors: inputs.vectors,
          depthHistory: reflection.depthView,
          traceOut: own.fresh,
          pendingIn: { buffer: own.refined },
        }),
        ...surfaceHitImprintsEntries(REFLECTION_HIT_BINDINGS, hit),
        ...rayFogBindEntries(REFLECTION_FOG_BINDINGS, true, inputs.fog),
        {
          binding: REFLECTION_TRACE_BINDINGS.hits,
          resource: { buffer: own.hits(words, grid) },
        },
      ],
    })
  // The trace of the rays: the surface's pixels and rays, the lights, the cut's tables, the rays missed and the hits' buffer.
  const hitsOf = (pixels: SurfacePixels, own: ReflectionGrids) =>
    device.createBindGroup({
      layout: hardwareHitLayout(device),
      entries: [
        ...namedEntries(REFLECTION_TRACE_BINDINGS, {
          flags: pixels.flags,
          normals: pixels.normals,
          lobes: pixels.lobes,
          rays: own.rays,
          lights: { buffer: inputs.lights },
          pendingIn: { buffer: own.refined },
          hits: { buffer: own.hits(words, grid) },
        }),
        ...dagReadGroupEntries(views),
      ],
    })
  return (trace.hardware.groups = {
    closures: sides.map((side) => {
      const normals = inputs.closureNormals?.[side.closure - 1]
      if (!normals) return undefined
      const pixels = { flags: side.flagsView, normals, lobes: side.lobesView }
      return { surface: surface(pixels, side.grids), hits: hitsOf(pixels, side.grids) }
    }),
    opaque: surface(inputs, grids),
    scene,
    hits: hitsOf(inputs, grids),
    maskedScene,
  })
}
