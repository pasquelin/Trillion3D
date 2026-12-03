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
  hardwareOwnRoundLayout,
  hardwareSceneLayout,
  hardwareTraceLayout,
  REFLECTION_FOG_BINDINGS,
  REFLECTION_HARDWARE_SCENE,
  REFLECTION_HIT_BINDINGS,
  REFLECTION_OWN_ROUND,
  REFLECTION_TRACE_BINDINGS,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import { oncePerSharedDeviceKey } from '../../../gpu/core/deviceTenure.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import type { TraceInputs, TraceResources } from './traceGroups.ts'

/** The groups of a surface's own rays (`ownRaysWgsl.ts`), bound only in their pass, on the layouts of the trace and the answer of the rays sent
 *  whole, over the list of the blocks the marking filled — the list of the rays the screen missed (`pending`), which the scene stage has run
 *  over —, the trace's other list the rays sent whole, which it does not fill. The marking runs over the trace's own group
 *  (`HardwareGroups.hits`): over the rays sent whole (`triangleRays`), filling that list. */
type OwnGroups = { hits: GPUBindGroup; answer: GPUBindGroup }

/** A closure's groups through the triangles: the answer's, the trace's and its own rays'. */
type ClosureHardwareGroups = { surface: GPUBindGroup; hits: GPUBindGroup; own: OwnGroups }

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
  closures: (ClosureHardwareGroups | undefined)[]
}

/** The closure sides of a view that has none past the first: one list, never written. */
const NO_SIDES: NonNullable<TraceResources['closureSides']>['sides'] = []

/** The round `round` of the own rays in a uniform of its own, written once: a constant every session on a device binds alike, made once in
 *  the device's tenure and given back at its end — no session's to give back at its close. */
const ownRound = oncePerSharedDeviceKey((device: GPUDevice, round: number) => {
  const buffer = uniformBuffer(device, `Trillion3D reflection own rays round ${round}`, 16)
  device.queue.writeBuffer(buffer, 0, new Uint32Array([round]))
  return buffer
})

/** The group of the round `round` of the own rays (`REFLECTION_OWN_ROUND`, `ownRaysWgsl.ts`), once a device and a round, made by the first
 *  image that runs it over the round's uniform (`ownRound`). */
export const ownRoundGroup = oncePerDeviceKey((device: GPUDevice, round: number) =>
  device.createBindGroup({
    layout: hardwareOwnRoundLayout(device),
    entries: [
      { binding: REFLECTION_OWN_ROUND.binding, resource: { buffer: ownRound(device, round) } },
    ],
  }),
)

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

/** The entries both groups 0 of a surface name: its pixels and its rays, and the lights. */
const surfaceEntries = (kit: HardwareKit, pixels: SurfacePixels, grids: ReflectionGrids) => ({
  flags: pixels.flags,
  normals: pixels.normals,
  lobes: pixels.lobes,
  rays: grids.rays,
  lights: { buffer: kit.inputs.lights },
})

/** The answer's group 0 over the list `over`: the surface's pixels and rays, the lights, the vectors and the last image's depth, the fresh grid,
 *  the movers' list, what a hit reads of the cache, the fog and the hits' buffer. */
function answerGroup(
  kit: HardwareKit,
  pixels: SurfacePixels,
  grids: ReflectionGrids,
  over: GPUBuffer,
) {
  const { device, inputs, reflection } = kit
  return device.createBindGroup({
    layout: kit.layout,
    entries: [
      ...namedEntries(REFLECTION_TRACE_BINDINGS, {
        ...surfaceEntries(kit, pixels, grids),
        vectors: inputs.vectors,
        depthHistory: reflection.depthView,
        traceOut: grids.fresh,
        pendingIn: { buffer: over },
        movers: { buffer: inputs.movers },
      }),
      ...surfaceHitImprintsEntries(REFLECTION_HIT_BINDINGS, inputs.hit),
      ...rayFogBindEntries(REFLECTION_FOG_BINDINGS, true, inputs.fog),
      {
        binding: REFLECTION_TRACE_BINDINGS.hits,
        resource: { buffer: grids.hits(kit.words, kit.grid) },
      },
    ],
  })
}

/** The trace's group 0 over the list `over`, the list `out` the marking fills: the surface's pixels and rays, the lights, the cut's tables and the
 *  hits' buffer. */
function traceGroup(
  kit: HardwareKit,
  pixels: SurfacePixels,
  grids: ReflectionGrids,
  [over, out]: readonly [GPUBuffer, GPUBuffer],
) {
  return kit.device.createBindGroup({
    layout: hardwareHitLayout(kit.device),
    entries: [
      ...namedEntries(REFLECTION_TRACE_BINDINGS, {
        ...surfaceEntries(kit, pixels, grids),
        pendingIn: { buffer: over },
        hits: { buffer: grids.hits(kit.words, kit.grid) },
        pendingOut: { buffer: out },
      }),
      ...dagReadGroupEntries(kit.views),
    ],
  })
}

/** A surface's groups: the answer's (`surface`) and the trace's (`hits`) over the rays sent whole to the triangles (`triangleRays`), the marking of
 *  the blocks running over the trace's too and filling the list of the rays the screen missed (`pending`); and its own rays' (`OwnGroups`), their
 *  trace and their answer over that list. */
const surfaceGroups = (kit: HardwareKit, pixels: SurfacePixels, grids: ReflectionGrids) => ({
  surface: answerGroup(kit, pixels, grids, grids.triangleRays),
  hits: traceGroup(kit, pixels, grids, [grids.triangleRays, grids.pending]),
  own: {
    hits: traceGroup(kit, pixels, grids, [grids.pending, grids.triangleRays]),
    answer: answerGroup(kit, pixels, grids, grids.pending),
  },
})

/** The resources the groups name, recorded in the identity they are made again when it moves. */
function recordHardwareInputs(kit: HardwareKit) {
  const { reflection, inputs, views, words, grid } = kit
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { next } = reflection.trace.hardware.identity
  const { hit } = inputs
  let n = 0
  next[n++] = kit.layout
  next[n++] = reflection.grids
  next[n++] = inputs.flags
  next[n++] = inputs.normals
  next[n++] = inputs.lobes
  next[n++] = inputs.lights
  next[n++] = inputs.fog.cubemap
  next[n++] = inputs.fog.sampler
  next[n++] = inputs.vectors
  next[n++] = reflection.depthView
  next[n++] = inputs.movers
  next[n++] = hit.tables
  next[n++] = hit.depth
  next[n++] = hit.final
  next[n++] = hit.feedback
  next[n++] = hit.instances
  next[n++] = reflection.grids.hits(words, grid)
  const sides = reflection.closureSides?.sides ?? NO_SIDES
  for (let at = 0; at < sides.length; at++) {
    const side = sides[at]!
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
}

/** The groups of each surface, the opaque one's and each closure's past the first, none for a closure whose normals the frame does not bind. */
function surfacesGroups(kit: HardwareKit) {
  const { reflection, inputs } = kit
  const closures = (reflection.closureSides?.sides ?? []).map((side) => {
    const normals = inputs.closureNormals?.[side.closure - 1]
    if (!normals) return undefined
    return surfaceGroups(kit, { flags: side.flagsView, normals, lobes: side.lobesView }, side.grids)
  })
  const { surface, hits, own } = surfaceGroups(kit, inputs, reflection.grids)
  return { closures, opaque: surface, hits, own }
}

/**
 * The groups of the scene stage over the image's scene trace `rays` (`SceneRays`): group 0 of each surface, the scene stage's own
 * (`hardwareSceneLayout`) — the surface's pixels, its rays, the lights, the fog's cubemap, the surfaces' vectors and the last image's depth, the fresh grid, the
 * rays sent whole and what a hit reads of the surface atlas —, the trace's (`hardwareHitLayout`), the own rays' (`surfaceGroups`), and the scene trace's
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
  const { device, trace } = reflection
  const kit: HardwareKit = {
    device,
    layout: hardwareSceneLayout(device, light),
    reflection,
    inputs,
    views: rays.views,
    words: reflectionHitWords(lit),
    grid,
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
