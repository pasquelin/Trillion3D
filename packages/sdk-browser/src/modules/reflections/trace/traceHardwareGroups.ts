import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { dagReadGroupEntries } from '../../../geometry/dag/shader/bindings.ts'
import { surfaceHitCardsEntries } from '../../../lighting/surfaceCache/hitWgsl.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import type { SceneRays } from '../../../lighting/surfaceCache/lighting/surfaceLighting.ts'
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

/** The groups of a surface's own rays (`ownRaysWgsl.ts`), on the layouts of the trace and the answer of the rays sent whole, over the list of the
 *  blocks the marking filled — the list of the rays the screen missed (`pending`), which the scene stage has run over. The marking runs over the
 *  trace's own group (`HardwareGroups.hits`): over the rays sent whole (`refined`), filling that list. */
export type OwnGroups = { hits: GPUBindGroup; answer: GPUBindGroup }

/** The groups of the scene stage that casts its rays through the scene's triangles (`../sceneTraceHardware.ts`): for the answer and for the trace of the rays, the opaque surface's, each closure's and the
 *  scene trace's, with what they were made over; what a view's hardware scene groups hold once made (`TraceGroups.hardware`,
 *  `../../../lighting/reflections/traceState.ts`). */
export type HardwareGroups = {
  opaque: GPUBindGroup
  scene: GPUBindGroup
  /** The trace's group 0 (and the marking's), and its scene trace group with the any-hit test. */
  hits: GPUBindGroup
  maskedScene: GPUBindGroup
  /** The opaque surface's own rays' groups. */
  own: OwnGroups
  /** The answer's, the trace's and the own rays' groups of each closure past the first (`TraceResources.closureSides`), in their order; none for one whose normals the frame does not bind. */
  closures: ({ surface: GPUBindGroup; hits: GPUBindGroup; own: OwnGroups } | undefined)[]
}

/** The textures of a surface's pixels both groups of a surface bind. */
type SurfacePixels = { flags: GPUTextureView; normals: GPUTextureView; lobes: GPUTextureView }

/** What the image's groups of the scene stage through the triangles are made over: the answer's layout, the trace's resources and inputs, the
 *  cut's tables the trace of the rays binds, and the words of a hit's record and the grid the image uses, which size the hits' buffers. */
interface HardwareKit {
  device: GPUDevice
  layout: GPUBindGroupLayout
  reflection: TraceResources
  inputs: TraceInputs
  views: SceneRays['views']
  words: number
  grid: readonly [number, number]
}

/** The answer's group 0 over the list `over`: the surface's pixels and rays, the lights, the vectors and the last image's depth, the fresh grid,
 *  the movers' list, what a hit reads of the cache, the fog and the hits' buffer. */
function answerGroup(
  kit: HardwareKit,
  pixels: SurfacePixels,
  own: ReflectionGrids,
  over: GPUBuffer,
) {
  const { device, inputs, reflection } = kit
  return device.createBindGroup({
    layout: kit.layout,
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
        pendingIn: { buffer: over },
        movers: { buffer: inputs.movers },
      }),
      ...surfaceHitCardsEntries(REFLECTION_HIT_BINDINGS, inputs.hit),
      ...rayFogBindEntries(REFLECTION_FOG_BINDINGS, true, inputs.fog),
      {
        binding: REFLECTION_TRACE_BINDINGS.hits,
        resource: { buffer: own.hits(kit.words, kit.grid) },
      },
    ],
  })
}

/** The trace's group 0 over the list `over`, the list `out` the marking fills: the surface's pixels and rays, the lights, the cut's tables and the
 *  hits' buffer. */
function traceGroup(
  kit: HardwareKit,
  pixels: SurfacePixels,
  own: ReflectionGrids,
  [over, out]: readonly [GPUBuffer, GPUBuffer],
) {
  return kit.device.createBindGroup({
    layout: hardwareHitLayout(kit.device),
    entries: [
      ...namedEntries(REFLECTION_TRACE_BINDINGS, {
        flags: pixels.flags,
        normals: pixels.normals,
        lobes: pixels.lobes,
        rays: own.rays,
        lights: { buffer: kit.inputs.lights },
        pendingIn: { buffer: over },
        hits: { buffer: own.hits(kit.words, kit.grid) },
        pendingOut: { buffer: out },
      }),
      ...dagReadGroupEntries(kit.views),
    ],
  })
}

/** The trace's group of the rays sent whole to the triangles (`refined`), which the marking of the blocks runs over too, filling the list of the
 *  rays the screen missed (`pending`). */
const wholeGroup = (kit: HardwareKit, pixels: SurfacePixels, own: ReflectionGrids) =>
  traceGroup(kit, pixels, own, [own.refined, own.pending])

/** The own rays' groups of a surface: their trace and their answer over the list of the blocks the marking filled (`pending`), the trace's other
 *  list, which it does not fill, the rays sent whole. */
const ownGroups = (kit: HardwareKit, pixels: SurfacePixels, own: ReflectionGrids): OwnGroups => ({
  hits: traceGroup(kit, pixels, own, [own.pending, own.refined]),
  answer: answerGroup(kit, pixels, own, own.pending),
})

/** The resources the groups name, recorded in the identity they are made again when it moves. */
function recordHardwareInputs(kit: HardwareKit) {
  const { reflection, inputs, views, words, grid } = kit
  const { next } = reflection.trace.hardware.identity
  const { hit } = inputs
  next.length = 0
  next.push(kit.layout, reflection.grids)
  next.push(inputs.flags, inputs.normals, inputs.lobes, inputs.lights)
  next.push(inputs.fog.cubemap, inputs.fog.sampler)
  next.push(inputs.vectors, reflection.depthView, inputs.movers)
  next.push(hit.tables, hit.depth, hit.final, hit.feedback, hit.instances)
  next.push(reflection.grids.hits(words, grid))
  for (const side of reflection.closureSides?.sides ?? [])
    next.push(
      side.flagsView,
      side.grids.hits(words, grid),
      inputs.closureNormals?.[side.closure - 1],
    )
  // The cut's tables the trace of the rays binds (`dagReadGroupEntries`).
  next.push(views.nodes, views.frames, views.worlds, views.tree)
}

/** The groups of each surface, the opaque one's and each closure's past the first, none for a closure whose normals the frame does not bind. */
function surfacesGroups(kit: HardwareKit) {
  const { reflection, inputs } = kit
  const { grids } = reflection
  return {
    closures: (reflection.closureSides?.sides ?? []).map((side) => {
      const normals = inputs.closureNormals?.[side.closure - 1]
      if (!normals) return undefined
      const pixels = { flags: side.flagsView, normals, lobes: side.lobesView }
      return {
        surface: answerGroup(kit, pixels, side.grids, side.grids.refined),
        hits: wholeGroup(kit, pixels, side.grids),
        own: ownGroups(kit, pixels, side.grids),
      }
    }),
    opaque: answerGroup(kit, inputs, grids, grids.refined),
    hits: wholeGroup(kit, inputs, grids),
    own: ownGroups(kit, inputs, grids),
  }
}

/**
 * The groups of the scene stage over the image's scene trace `rays` (`SceneRays`): group 0 of each surface, the scene stage's own
 * (`hardwareSceneLayout`) — the surface's pixels, its rays, the lights, the fog's cubemap, the surfaces' vectors and the last image's depth, the fresh grid, the
 * rays sent whole and what a hit reads of the surface cache —, the trace's (`hardwareHitLayout`), the own rays' (`ownGroups`), and the scene trace's
 * (`hardwareTraceLayout`): the surfaces' made again only when a resource they name is not the one they were made over, the scene trace's
 * by its own binder (`sceneTraceGroupBinder`), which keeps it while its layout and buffers stay. `hits`: whether the stage keeps the key of a hit's
 * material (`lit`) and the grid the image uses, which size the hits' buffers.
 */
export function hardwareTraceGroups(
  reflection: TraceResources,
  inputs: TraceInputs,
  rays: SceneRays,
  light: LightAtlasFormat,
  hits: { lit: boolean; grid: readonly [number, number] },
): HardwareGroups {
  const { device, trace } = reflection
  const kit: HardwareKit = {
    device,
    layout: hardwareSceneLayout(device, light),
    reflection,
    inputs,
    views: rays.views,
    words: reflectionHitWords(hits.lit),
    grid: hits.grid,
  }
  recordHardwareInputs(kit)
  const scene = trace.hardware.sceneGroup(
    hardwareTraceLayout(device),
    rays.sceneTrace,
    REFLECTION_HARDWARE_SCENE.first,
  )
  const maskedScene = trace.hardware.maskedSceneGroup(
    hardwareMaskedTraceLayout(device),
    rays.sceneTrace,
    REFLECTION_HARDWARE_SCENE.first,
  )
  const held = trace.hardware.groups
  if (!trace.hardware.identity.moved() && held) {
    held.scene = scene
    held.maskedScene = maskedScene
    return held
  }
  return (trace.hardware.groups = { ...surfacesGroups(kit), scene, maskedScene })
}
